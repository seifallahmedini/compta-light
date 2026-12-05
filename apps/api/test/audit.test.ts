import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { AuditPage, Entry, FiscalYear } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { withTenant } from '../src/db/withTenant.js';
import { discardTeif, importTeif, previewTeif } from '../src/modules/imports/teif.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { testConfig } from './helpers.js';
import { ledgerCompany } from './ledger-fixtures.js';

let t: TestDatabase;
let app: App;
beforeAll(async () => {
  t = await createTestDatabase();
  app = await buildApp({ config: testConfig(t.url), pool: t.pool });
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await t.close();
});

type Co = Awaited<ReturnType<typeof ledgerCompany>>;
const call = (co: Co, method: string, url: string, payload?: object) =>
  app.inject({ method: method as 'GET', url, headers: { cookie: co.cookie }, payload });
const teif = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../packages/domain/test/fixtures/teif/${name}`, import.meta.url)),
  );

async function draft(co: Co, date: string, label: string, amount = '100') {
  const res = await call(co, 'POST', '/entries', {
    journalId: co.journal('OD'),
    date,
    label,
    lines: [
      { accountId: co.account('604'), debit: amount, credit: null },
      { accountId: co.account('4011'), debit: null, credit: amount },
    ],
  });
  if (res.statusCode !== 201) throw new Error(res.body);
  return res.json() as Entry;
}

const history = async (co: Co, query = '') =>
  (await call(co, 'GET', `/audit-events${query}`)).json() as AuditPage;

describe('audit log', () => {
  it('I-031-01 post, reverse, delete, import, lock and unlock each leave an event', async () => {
    // The TEIF fixtures are addressed to this matricule fiscal.
    const co = await ledgerCompany(app, t, { matriculeFiscal: '7654321C/A/M/000' });
    const ids = { tenantId: co.tenantId, userId: co.userId };

    const e1 = await draft(co, '2027-01-10', 'Achat fournitures');
    await call(co, 'POST', `/entries/${e1.id}/post`);
    await call(co, 'POST', `/entries/${e1.id}/reverse`, { date: '2027-01-20' });
    const e2 = await draft(co, '2027-01-12', 'Brouillon à jeter');
    await call(co, 'DELETE', `/entries/${e2.id}`);

    const imported = await withTenant(t.db, co.tenantId, (tx) =>
      importTeif(tx, ids, { name: 'facture-garage.xml', content: teif('v188-simple.xml') }),
    );
    // The invoice is dated in January: post it so the month can be locked.
    expect((await call(co, 'POST', `/entries/${imported.entryId}/post`)).statusCode).toBe(200);
    const pending = await withTenant(t.db, co.tenantId, (tx) =>
      previewTeif(tx, ids, { name: 'multi.xml', content: teif('v188-multirate.xml') }),
    );
    await withTenant(t.db, co.tenantId, (tx) => discardTeif(tx, pending.importId, ids));

    const years: FiscalYear[] = (await call(co, 'GET', '/fiscal-years')).json();
    const jan = years[0]!.periods[0]!;
    expect((await call(co, 'POST', `/periods/${jan.id}/lock`)).statusCode).toBe(200);
    await call(co, 'POST', `/periods/${jan.id}/unlock`, { reason: 'Facture oubliée' });

    const page = await history(co);
    expect(page.events.map((e) => e.action).reverse()).toEqual([
      'entry.post',
      'entry.reverse',
      'entry.delete',
      'import.confirm',
      'entry.post',
      'import.discard',
      'period.lock',
      'period.unlock',
    ]);
    // Oldest first wins, so `entry.post` is the manual entry, not the imported invoice.
    const byAction = Object.fromEntries(
      [...page.events]
        .reverse()
        .map((e) => [e.action, e])
        .reverse(),
    );
    expect(byAction['entry.post']).toMatchObject({
      targetType: 'entry',
      targetId: e1.id,
      actor: { id: co.userId },
      details: {
        number: 'OD-2027-0001',
        date: '2027-01-10',
        journal: 'OD',
        label: 'Achat fournitures',
      },
    });
    expect(byAction['entry.reverse']!.details).toMatchObject({
      number: 'OD-2027-0002',
      reversedId: e1.id,
      reversedNumber: 'OD-2027-0001',
    });
    expect(byAction['entry.delete']!.details).toEqual({
      date: '2027-01-12',
      label: 'Brouillon à jeter',
    });
    expect(byAction['import.confirm']!.details).toMatchObject({
      kind: 'teif',
      file: 'facture-garage.xml',
      documentNumber: 'FA-2026-0417',
      supplier: 'GARAGE AUTO LAC SARL',
      posted: false,
    });
    expect(byAction['import.discard']!.details).toEqual({ kind: 'teif', file: 'multi.xml' });
    expect(byAction['period.unlock']!.details).toMatchObject({ reason: 'Facture oubliée' });

    // Filter by family, and page through with the cursor.
    expect((await history(co, '?family=entry')).events).toHaveLength(4);
    const first = await history(co, '?limit=5');
    expect(first.events).toHaveLength(5);
    const rest = await history(co, `?limit=5&before=${first.nextCursor}`);
    expect(rest.events.map((e) => e.action)).toEqual([
      'entry.delete',
      'entry.reverse',
      'entry.post',
    ]);
    expect(rest.nextCursor).toBeNull();

    // Another company sees none of it.
    const other = await ledgerCompany(app, t);
    expect((await history(other)).events).toEqual([]);
    expect((await history(other, `?before=${first.nextCursor}`)).events).toEqual([]);
  });

  it('I-031-02 the audit table is append-only for the app', async () => {
    const co = await ledgerCompany(app, t);
    const e = await draft(co, '2027-02-01', 'Pour l’historique');
    await call(co, 'POST', `/entries/${e.id}/post`);

    const attempt = (statement: ReturnType<typeof sql>) =>
      withTenant(t.db, co.tenantId, (tx) => tx.execute(statement)).then(
        () => 'ok',
        (err: Error & { cause?: Error }) => String(err.cause?.message ?? err.message),
      );
    expect(await attempt(sql`update audit_events set action = 'x'`)).toMatch(/permission denied/);
    expect(await attempt(sql`delete from audit_events`)).toMatch(/permission denied/);
    expect((await history(co)).events).toHaveLength(1);
  });
});
