import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { Entry, Partner } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { withTenant } from '../src/db/withTenant.js';
import { importTeif } from '../src/modules/imports/teif.js';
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

const fixture = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../packages/domain/test/fixtures/teif/${name}`, import.meta.url)),
  );
type Co = Awaited<ReturnType<typeof ledgerCompany>>;
// The fixtures are addressed to 7654321C/A/M/000.
const company = () => ledgerCompany(app, t, { matriculeFiscal: '7654321C/A/M/000' });
const run = <T>(co: Co, fn: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(t.db, co.tenantId, fn);
const importFile = (co: Co, name: string, content = fixture(name)) =>
  run(co, (tx) => importTeif(tx, { tenantId: co.tenantId, userId: co.userId }, { name, content }));
const errorOf = async (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status?: number; code?: string; message: string }) => ({
      status: e.status,
      code: e.code,
      message: e.message,
    }),
  );
const get = (co: Co, url: string) =>
  app.inject({ method: 'GET', url, headers: { cookie: co.cookie } });

describe('TEIF import', () => {
  it('creates the supplier and a balanced purchase draft in AC, and keeps the file', async () => {
    const co = await company();
    const res = await importFile(co, 'v188-simple.xml');
    expect(res.supplier).toMatchObject({ name: 'GARAGE AUTO LAC SARL', created: true });
    expect(res.review).toEqual(['DEFAULT_ACCOUNT', 'SUPPLIER_NEW']);

    const entry: Entry = (await get(co, `/entries/${res.entryId}`)).json();
    expect(entry).toMatchObject({
      status: 'draft',
      journal: { code: 'AC' },
      label: 'Facture fournisseur FA-2026-0417 GARAGE AUTO LAC SARL',
      totalDebit: '72950.000',
      totalCredit: '72950.000',
    });
    expect(entry.lines[0]).toMatchObject({
      accountCode: '4011',
      credit: '72950.000',
      partnerName: 'GARAGE AUTO LAC SARL',
    });
    expect(
      entry.lines.find((l) => l.taxCode === 'TVA19' && l.accountCode === '43666'),
    ).toMatchObject({
      debit: '11561.899',
      taxBase: '60852.101',
    });
    const posted = await app.inject({
      method: 'POST',
      url: `/entries/${res.entryId}/post`,
      headers: { cookie: co.cookie },
    });
    expect(posted.json().number).toBe('AC-2027-0001');

    const stored = await run(co, (tx) =>
      tx.execute<{ n: number; mf: string; doc: string }>(
        sql`select octet_length(content) as n, partner_mf as mf, document_number as doc from imports`,
      ),
    );
    expect(stored.rows).toEqual([
      { n: fixture('v188-simple.xml').length, mf: '1234567RAM000', doc: 'FA-2026-0417' },
    ]);
  });

  it('uses an existing supplier and its usual expense account', async () => {
    const co = await company();
    const p: Partner = (
      await app.inject({
        method: 'POST',
        url: '/partners',
        headers: { cookie: co.cookie },
        payload: {
          kind: 'supplier',
          name: 'Garage habituel',
          matriculeFiscal: '1234567R/A/M/000',
          defaultAccountId: co.account('615'),
        },
      })
    ).json();
    const res = await importFile(co, 'v188-simple.xml');
    expect(res.supplier).toEqual({ id: p.id, name: 'Garage habituel', created: false });
    expect(res.review).toEqual([]);
    const entry: Entry = (await get(co, `/entries/${res.entryId}`)).json();
    expect(entry.lines.filter((l) => l.accountCode === '615').map((l) => l.debit)).toEqual([
      '60852.101',
      '535.000',
    ]);
  });

  it('I-024-02 the same file twice is refused', async () => {
    const co = await company();
    await importFile(co, 'v188-simple.xml');
    expect(await errorOf(importFile(co, 'v188-simple.xml'))).toMatchObject({
      status: 409,
      code: 'DUPLICATE_FILE',
    });
  });

  it('I-024-01 the same supplier invoice in another file is refused', async () => {
    const co = await company();
    await importFile(co, 'v188-simple.xml');
    // Same invoice, different bytes (re-exported without the TTN block).
    const other = Buffer.from(
      fixture('v188-simple.xml')
        .toString('utf8')
        .replace(/<RefTtnVal>[\s\S]*<\/RefTtnVal>/, ''),
    );
    expect(await errorOf(importFile(co, 'copie.xml', other))).toMatchObject({
      status: 409,
      code: 'DUPLICATE_INVOICE',
    });
  });

  it('a typed purchase with the same supplier and number also blocks the import', async () => {
    const co = await company();
    const p: Partner = (
      await app.inject({
        method: 'POST',
        url: '/partners',
        headers: { cookie: co.cookie },
        payload: { kind: 'supplier', name: 'Garage', matriculeFiscal: '1234567RAM000' },
      })
    ).json();
    await app.inject({
      method: 'POST',
      url: '/entries/quick',
      headers: { cookie: co.cookie },
      payload: {
        kind: 'purchase',
        date: '2027-01-15',
        reference: 'FA-2026-0417',
        partnerId: p.id,
        lines: [{ accountId: co.account('615'), ht: '100', taxCode: 'TVA19' }],
      },
    });
    expect(await errorOf(importFile(co, 'v188-simple.xml'))).toMatchObject({
      status: 409,
      code: 'DUPLICATE_INVOICE',
    });
  });

  it('deleting the draft frees the file for a new import', async () => {
    const co = await company();
    const first = await importFile(co, 'v188-simple.xml');
    await app.inject({
      method: 'DELETE',
      url: `/entries/${first.entryId}`,
      headers: { cookie: co.cookie },
    });
    const again = await importFile(co, 'v188-simple.xml');
    expect(again.entryId).not.toBe(first.entryId);
    expect(again.supplier.created).toBe(false);
  });

  it('refuses an invoice addressed to another company, and a broken file, with nothing saved', async () => {
    const co = await ledgerCompany(app, t, { matriculeFiscal: '1111111A/A/M/000' });
    expect(await errorOf(importFile(co, 'v188-simple.xml'))).toMatchObject({
      status: 422,
      code: 'TEIF_WRONG_BUYER',
    });
    expect(await errorOf(importFile(co, 'x.xml', Buffer.from('<TEIF>')))).toMatchObject({
      status: 422,
      code: 'TEIF_INVALID',
    });
    const count = await run(co, (tx) =>
      tx.execute<{ n: string }>(sql`select count(*)::text as n from imports`),
    );
    expect(count.rows[0]!.n).toBe('0');
  });

  it('a supplier known as a customer becomes both', async () => {
    const co = await company();
    await app.inject({
      method: 'POST',
      url: '/partners',
      headers: { cookie: co.cookie },
      payload: { kind: 'client', name: 'Garage client', matriculeFiscal: '1234567RAM000' },
    });
    const res = await importFile(co, 'v188-simple.xml');
    const p: Partner = (await get(co, `/partners/${res.supplier.id}`)).json();
    expect(p.kind).toBe('both');
  });

  it('companies cannot rewrite a stored file', async () => {
    const co = await company();
    await importFile(co, 'v188-simple.xml');
    const error = await run(co, (tx) => tx.execute(sql`update imports set content = 'x'`)).catch(
      (e: Error) => e,
    );
    expect(String((error as Error & { cause?: Error }).cause?.message)).toMatch(
      /permission denied/,
    );
  });

  it('I-172 the draft keeps the purchase input built from the file', async () => {
    const co = await company();
    const res = await importFile(co, 'v188-simple.xml');
    const { rows } = await t.pool.query('SELECT source_input FROM journal_entries WHERE id = $1', [
      res.entryId,
    ]);
    expect(rows[0].source_input).toMatchObject({
      kind: 'purchase',
      reference: 'FA-2026-0417',
      stamp: '1.000',
      totalTtc: '72950.000',
    });
  });
});
