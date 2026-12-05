import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Entry, Partner } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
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

async function supplier(co: Co, name = 'Garage agréé') {
  return (
    await call(co, 'POST', '/partners', {
      kind: 'supplier',
      name,
      matriculeFiscal: '1234567RAM000',
    })
  ).json() as Partner;
}

describe('quick entry API', () => {
  it('saves the i20 invoice as a balanced purchase draft that posts in AC', async () => {
    const co = await ledgerCompany(app, t);
    const p = await supplier(co);
    const res = await call(co, 'POST', '/entries/quick', {
      kind: 'purchase',
      date: '2027-01-20',
      reference: 'FA-2026-0417',
      partnerId: p.id,
      lines: [
        {
          accountId: co.account('615'),
          ht: '60852.101',
          taxCode: 'TVA19',
          label: 'Réparation i20',
        },
        { accountId: co.account('615'), ht: '535', taxCode: 'TVA0', label: 'Débours' },
      ],
      stamp: '1',
      totalTtc: '72950',
    });
    expect(res.statusCode, res.body).toBe(201);
    const entry: Entry = res.json();
    expect(entry).toMatchObject({
      status: 'draft',
      label: 'Facture fournisseur FA-2026-0417 Garage agréé',
      journal: { code: 'AC' },
      totalDebit: '72950.000',
      totalCredit: '72950.000',
    });
    expect(
      entry.lines.map((l) => [
        l.accountCode,
        l.debit,
        l.credit,
        l.taxCode,
        l.taxBase,
        l.partnerName,
      ]),
    ).toEqual([
      ['4011', null, '72950.000', null, null, 'Garage agréé'],
      ['615', '60852.101', null, 'TVA19', '60852.101', null],
      ['615', '535.000', null, 'TVA0', '535.000', null],
      ['43666', '11561.899', null, 'TVA19', '60852.101', null],
      ['6654', '1.000', null, null, null, null],
    ]);
    const posted = await call(co, 'POST', `/entries/${entry.id}/post`);
    expect(posted.json().number).toBe('AC-2027-0001');
  });

  it('E-022 path: a sale with timbre goes to VT with its tax data, and a reversal keeps it', async () => {
    const co = await ledgerCompany(app, t);
    const sale: Entry = (
      await call(co, 'POST', '/entries/quick', {
        kind: 'sale',
        date: '2027-01-10',
        reference: 'F-001',
        partnerName: 'Client comptoir',
        lines: [{ accountId: co.account('705'), ht: '1000', taxCode: 'TVA19' }],
        stamp: '1',
      })
    ).json();
    expect(sale.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
      ['4111', '1191.000', null],
      ['705', null, '1000.000'],
      ['436711', null, '190.000'],
      ['437', null, '1.000'],
    ]);
    await call(co, 'POST', `/entries/${sale.id}/post`);
    const rev: Entry = (
      await call(co, 'POST', `/entries/${sale.id}/reverse`, { date: '2027-01-11' })
    ).json();
    expect(rev.lines.find((l) => l.accountCode === '436711')).toMatchObject({
      debit: '190.000',
      taxCode: 'TVA19',
      taxBase: '1000.000',
    });
  });

  it('refuses the same supplier invoice twice', async () => {
    const co = await ledgerCompany(app, t);
    const p = await supplier(co);
    const body = {
      kind: 'purchase',
      date: '2027-01-20',
      reference: 'FA-9',
      partnerId: p.id,
      lines: [{ accountId: co.account('606'), ht: '100', taxCode: 'TVA19' }],
    };
    expect((await call(co, 'POST', '/entries/quick', body)).statusCode).toBe(201);
    const dup = await call(co, 'POST', '/entries/quick', body);
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toMatchObject({ code: 'QUICK_DUPLICATE' });
    expect(dup.json().title).toContain('déjà saisie (brouillon)');
  });

  it('review fix: a reversed invoice can be entered again, corrected', async () => {
    const co = await ledgerCompany(app, t);
    const p = await supplier(co);
    const body = {
      kind: 'purchase',
      date: '2027-01-20',
      reference: 'FA-10',
      partnerId: p.id,
      lines: [{ accountId: co.account('606'), ht: '100', taxCode: 'TVA19' }],
    };
    const first: Entry = (await call(co, 'POST', '/entries/quick', body)).json();
    expect((await call(co, 'POST', `/entries/${first.id}/post`)).statusCode).toBe(200);
    expect((await call(co, 'POST', '/entries/quick', body)).statusCode).toBe(409);
    expect(
      (await call(co, 'POST', `/entries/${first.id}/reverse`, { date: '2027-01-25' })).statusCode,
    ).toBe(201);
    const corrected = await call(co, 'POST', '/entries/quick', {
      ...body,
      lines: [{ accountId: co.account('606'), ht: '110', taxCode: 'TVA19' }],
    });
    expect(corrected.statusCode, corrected.body).toBe(201);
  });

  it('reports domain errors as 422 with their code', async () => {
    const co = await ledgerCompany(app, t);
    const res = await call(co, 'POST', '/entries/quick', {
      kind: 'sale',
      date: '2027-01-10',
      reference: 'F-2',
      lines: [{ accountId: co.account('705'), ht: '1000', taxCode: 'TVA19' }],
      totalTtc: '1190.020',
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe('ROUNDING_TOO_LARGE');
  });

  it('cannot attach another company’s partner to a line', async () => {
    const a = await ledgerCompany(app, t);
    const b = await ledgerCompany(app, t);
    const foreign = await supplier(a);
    const res = await call(b, 'POST', '/entries', {
      journalId: b.journal('OD'),
      date: '2027-01-10',
      label: 'Test',
      lines: [
        { accountId: b.account('606'), debit: '10', credit: null },
        { accountId: b.account('4011'), debit: null, credit: '10', partnerId: foreign.id },
      ],
    });
    expect(res.statusCode).toBe(404);
    const quick = await call(b, 'POST', '/entries/quick', {
      kind: 'purchase',
      date: '2027-01-10',
      reference: 'X',
      partnerId: foreign.id,
      lines: [{ accountId: b.account('606'), ht: '10', taxCode: 'TVA19' }],
    });
    expect(quick.statusCode).toBe(404);
  });

  describe('stored input for the invoice preview', () => {
    const sourceInput = async (id: string) =>
      (await t.pool.query('SELECT source_input FROM journal_entries WHERE id = $1', [id])).rows[0]
        .source_input;
    const sale = (co: Co) => ({
      kind: 'sale',
      date: '2027-01-20',
      reference: 'FV-2027-001',
      partnerId: null,
      partnerName: 'Client comptoir',
      lines: [{ accountId: co.account('705'), ht: '1000', taxCode: 'TVA19', label: 'Formation' }],
      stamp: '1',
    });

    it('I-171 a quick entry keeps the validated input', async () => {
      const co = await ledgerCompany(app, t);
      const entry: Entry = (await call(co, 'POST', '/entries/quick', sale(co))).json();
      expect(await sourceInput(entry.id)).toMatchObject({
        kind: 'sale',
        reference: 'FV-2027-001',
        partnerName: 'Client comptoir',
        lines: [{ accountId: co.account('705'), ht: '1000', taxCode: 'TVA19', label: 'Formation' }],
        stamp: '1',
      });
    });

    it('I-173 editing the draft as a plain entry drops the stored input', async () => {
      const co = await ledgerCompany(app, t);
      const entry: Entry = (await call(co, 'POST', '/entries/quick', sale(co))).json();
      const res = await call(co, 'PUT', `/entries/${entry.id}`, {
        journalId: entry.journal.id,
        date: entry.date,
        label: 'Vente corrigée à la main',
        lines: entry.lines.map((l) => ({
          accountId: l.accountId,
          debit: l.debit,
          credit: l.credit,
          label: l.label,
          partnerId: l.partnerId,
          taxCode: l.taxCode,
          taxBase: l.taxBase,
        })),
      });
      expect(res.statusCode, res.body).toBe(200);
      expect(await sourceInput(entry.id)).toBeNull();
    });
  });
});
