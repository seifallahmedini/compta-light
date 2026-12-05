import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Entry, InvoiceView, Partner } from '@compta/domain';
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

type Co = Awaited<ReturnType<typeof ledgerCompany>>;
const call = (co: Co, method: string, url: string, payload?: object) =>
  app.inject({ method: method as 'GET', url, headers: { cookie: co.cookie }, payload });
const invoiceOf = async (co: Co, id: string) => {
  const res = await call(co, 'GET', `/entries/${id}/invoice`);
  return { status: res.statusCode, body: res.json() as { view: InvoiceView; source: string } };
};
const teifFixture = readFileSync(
  fileURLToPath(
    new URL('../../../packages/domain/test/fixtures/teif/v188-simple.xml', import.meta.url),
  ),
);

async function client(co: Co) {
  return (
    await call(co, 'POST', '/partners', {
      kind: 'client',
      name: 'Société Dar El Kitab',
      matriculeFiscal: '4567891DAM000',
      address: 'Avenue Habib Bourguiba, Tunis',
    })
  ).json() as Partner;
}

const sale = (co: Co, partnerId: string | null) => ({
  kind: 'sale',
  date: '2027-01-20',
  reference: 'FV-2027-012',
  partnerId,
  partnerName: partnerId ? null : 'Client comptoir',
  lines: [
    { accountId: co.account('705'), ht: '1000', taxCode: 'TVA19', label: 'Formation Excel' },
    { accountId: co.account('705'), ht: '250', taxCode: 'TVA7', label: null },
  ],
  stamp: '1',
});

describe('GET /entries/:id/invoice', () => {
  it('I-181 an El Fatoora entry shows the invoice as filed, from the stored XML', async () => {
    const co = await ledgerCompany(app, t, { matriculeFiscal: '7654321C/A/M/000' });
    const { entryId } = await withTenant(t.db, co.tenantId, (tx) =>
      importTeif(
        tx,
        { tenantId: co.tenantId, userId: co.userId },
        { name: 'v188-simple.xml', content: teifFixture },
      ),
    );
    const { status, body } = await invoiceOf(co, entryId);
    expect(status).toBe(200);
    expect(body.source).toBe('teif');
    expect(body.view).toMatchObject({
      source: 'teif',
      number: 'FA-2026-0417',
      seller: { name: 'GARAGE AUTO LAC SARL', address: 'Route de la Marsa, 2045 Tunis' },
      totalTtc: '72950.000',
      ttnRef: '0123456789012345678901234567',
      signed: true,
    });
    expect(body.view.lines).toHaveLength(2);
  });

  it('I-182 a quick entry is rebuilt from what was typed, totals as posted', async () => {
    const co = await ledgerCompany(app, t);
    const p = await client(co);
    const entry: Entry = (await call(co, 'POST', '/entries/quick', sale(co, p.id))).json();
    expect((await call(co, 'POST', `/entries/${entry.id}/post`)).statusCode).toBe(200);
    const { status, body } = await invoiceOf(co, entry.id);
    expect(status).toBe(200);
    expect(body.source).toBe('quick');
    expect(body.view).toMatchObject({
      number: 'FV-2027-012',
      date: '2027-01-20',
      buyer: { name: 'Société Dar El Kitab', mf: '4567891D/A/M/000' },
      totalHt: '1250.000',
      totalTva: '207.500',
      stamp: '1.000',
      totalTtc: entry.totalDebit,
      missing: [],
    });
    expect(body.view.lines.map((l) => l.label)).toEqual([
      'Formation Excel',
      'Études et prestations de services',
    ]);
  });

  it('I-183 without the typed input, a reduced invoice is read from the journal lines', async () => {
    const co = await ledgerCompany(app, t);
    const p = await client(co);
    const entry: Entry = (await call(co, 'POST', '/entries/quick', sale(co, p.id))).json();
    await t.pool.query('UPDATE journal_entries SET source_input = NULL WHERE id = $1', [entry.id]);
    const { status, body } = await invoiceOf(co, entry.id);
    expect(status).toBe(200);
    expect(body.source).toBe('reduced');
    expect(body.view).toMatchObject({
      source: 'reduced',
      number: 'FV-2027-012',
      buyer: { name: 'Société Dar El Kitab' },
      totalHt: '1250.000',
      totalTva: '207.500',
      stamp: '1.000',
      totalTtc: '1458.500',
    });
    expect(body.view.taxes.map((x) => [x.base, x.amount])).toEqual([
      ['1000.000', '190.000'],
      ['250.000', '17.500'],
    ]);
  });

  it('I-184 a manual entry is not an invoice', async () => {
    const co = await ledgerCompany(app, t);
    const entry: Entry = (
      await call(co, 'POST', '/entries', {
        journalId: co.journal('OD'),
        date: '2027-01-15',
        label: 'Virement interne',
        lines: [
          { accountId: co.account('5321'), debit: '100', credit: null },
          { accountId: co.account('705'), debit: null, credit: '100' },
        ],
      })
    ).json();
    expect((await invoiceOf(co, entry.id)).status).toBe(404);
  });

  it('I-185 another company’s invoice is not found', async () => {
    const a = await ledgerCompany(app, t);
    const b = await ledgerCompany(app, t);
    const entry: Entry = (await call(a, 'POST', '/entries/quick', sale(a, null))).json();
    expect((await invoiceOf(a, entry.id)).status).toBe(200);
    expect((await invoiceOf(b, entry.id)).status).toBe(404);
  });
});
