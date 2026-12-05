import { PDFParse } from 'pdf-parse';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { withTenant } from '../src/db/withTenant.js';
import { generalLedger, journalListing, trialBalance } from '../src/modules/reports/queries.js';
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
type Line = [code: string, debit: string | null, credit: string | null];

async function entry(
  co: Co,
  journal: string,
  date: string,
  label: string,
  lines: Line[],
  post = true,
) {
  const created = await app.inject({
    method: 'POST',
    url: '/entries',
    headers: { cookie: co.cookie },
    payload: {
      journalId: co.journal(journal),
      date,
      label,
      lines: lines.map(([code, debit, credit]) => ({ accountId: co.account(code), debit, credit })),
    },
  });
  if (created.statusCode !== 201) throw new Error(created.body);
  if (!post) return created.json();
  const posted = await app.inject({
    method: 'POST',
    url: `/entries/${created.json().id}/post`,
    headers: { cookie: co.cookie },
  });
  if (posted.statusCode !== 200) throw new Error(posted.body);
  return posted.json();
}

/** January: one sale and one purchase; February: a payment; plus a draft that must not count. */
async function scenario() {
  const co = await ledgerCompany(app, t);
  await entry(co, 'VT', '2027-01-10', 'Facture 1', [
    ['4111', '1190', null],
    ['705', null, '1000'],
    ['436711', null, '190'],
  ]);
  await entry(co, 'AC', '2027-01-20', 'Fournitures', [
    ['606', '500', null],
    ['43666', '95', null],
    ['4011', null, '595'],
  ]);
  await entry(co, 'BQ', '2027-02-05', 'Règlement Facture 1', [
    ['5321', '1190', null],
    ['4111', null, '1190'],
  ]);
  await entry(
    co,
    'VT',
    '2027-02-06',
    'Brouillon',
    [
      ['4111', '9999', null],
      ['705', null, '9999'],
    ],
    false,
  );
  const run = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, co.tenantId, fn);
  return { co, run };
}

describe('report queries', () => {
  it('I-017-01 trial balance: debit and credit totals are equal', async () => {
    const { run } = await scenario();
    const tb = await run((tx) => trialBalance(tx, { from: '2027-01-01', to: '2027-12-31' }));
    expect(tb.totals.debit).toBe('2975.000');
    expect(tb.totals.credit).toBe('2975.000');
    expect(tb.totals.closingDebit).toBe(tb.totals.closingCredit);
    expect(tb.classes.map((c) => c.class)).toEqual([4, 5, 6, 7]);
  });

  it('I-017-02 opening balance holds movements before the period, not those in it', async () => {
    const { run } = await scenario();
    const tb = await run((tx) => trialBalance(tx, { from: '2027-02-01', to: '2027-02-28' }));
    const row = (code: string) => tb.classes.flatMap((c) => c.rows).find((r) => r.code === code)!;
    expect(row('4111')).toMatchObject({
      openingDebit: '1190.000',
      openingCredit: null,
      debit: '0.000',
      credit: '1190.000',
      closingDebit: null,
      closingCredit: null,
    });
    expect(row('5321')).toMatchObject({
      openingDebit: null,
      debit: '1190.000',
      closingDebit: '1190.000',
    });
    // An income account carries its January revenue into February (same fiscal year).
    expect(row('705')).toMatchObject({ openingCredit: '1000.000', closingCredit: '1000.000' });
    expect(tb.totals.openingDebit).toBe(tb.totals.openingCredit);
  });

  it('I-017-03 drafts are left out of every report', async () => {
    const { co, run } = await scenario();
    const tb = await run((tx) => trialBalance(tx, { from: '2027-01-01', to: '2027-12-31' }));
    const clients = tb.classes.flatMap((c) => c.rows).find((r) => r.code === '4111')!;
    expect(clients.debit).toBe('1190.000');
    const gl = await run((tx) =>
      generalLedger(tx, co.account('4111'), { from: '2027-01-01', to: '2027-12-31' }),
    );
    expect(gl!.lines.map((l) => l.label)).not.toContain('Brouillon');
    const jl = await run((tx) =>
      journalListing(tx, co.journal('VT'), { from: '2027-01-01', to: '2027-12-31' }),
    );
    expect(jl!.entries.map((e) => e.number)).toEqual(['VT-2027-0001']);
  });

  it('I-017-04 general ledger: running balance after each line', async () => {
    const { co, run } = await scenario();
    await entry(co, 'VT', '2027-02-15', 'Facture 2', [
      ['4111', '595', null],
      ['705', null, '500'],
      ['436711', null, '95'],
    ]);
    const gl = await run((tx) =>
      generalLedger(tx, co.account('4111'), { from: '2027-02-01', to: '2027-02-28' }),
    );
    expect(gl!.opening).toBe('1190.000');
    expect(gl!.lines.map((l) => [l.number, l.debit, l.credit, l.balance])).toEqual([
      ['BQ-2027-0001', null, '1190.000', '0.000'],
      ['VT-2027-0002', '595.000', null, '595.000'],
    ]);
    expect(gl).toMatchObject({
      totalDebit: '595.000',
      totalCredit: '1190.000',
      closing: '595.000',
    });
  });

  it('a summary account’s ledger includes its sub-accounts', async () => {
    const { co, run } = await scenario();
    const gl = await run((tx) =>
      generalLedger(tx, co.account('411'), { from: '2027-01-01', to: '2027-12-31' }),
    );
    expect(gl!.account.isPostable).toBe(false);
    expect(gl!.lines.map((l) => l.accountCode)).toEqual(['4111', '4111']);
    expect(gl!.closing).toBe('0.000');
  });

  it('I-018-02 journal listing is in number order with each entry’s lines', async () => {
    const { co, run } = await scenario();
    await entry(co, 'VT', '2027-01-05', 'Facture antérieure', [
      ['4111', '119', null],
      ['705', null, '100'],
      ['436711', null, '19'],
    ]);
    const jl = await run((tx) =>
      journalListing(tx, co.journal('VT'), { from: '2027-01-01', to: '2027-01-31' }),
    );
    expect(jl!.entries.map((e) => [e.number, e.date])).toEqual([
      ['VT-2027-0001', '2027-01-10'],
      ['VT-2027-0002', '2027-01-05'],
    ]);
    expect(jl!.entries[0]!.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
      ['4111', '1190.000', null],
      ['705', null, '1000.000'],
      ['436711', null, '190.000'],
    ]);
    expect(jl).toMatchObject({ totalDebit: '1309.000', totalCredit: '1309.000' });
  });

  it('another company’s entries never appear', async () => {
    const { run } = await scenario();
    await scenario();
    const tb = await run((tx) => trialBalance(tx, { from: '2027-01-01', to: '2027-12-31' }));
    expect(tb.totals.debit).toBe('2975.000');
  });
});

describe('reports API', () => {
  const get = (co: Co, url: string) =>
    app.inject({ method: 'GET', url, headers: { cookie: co.cookie } });

  it('I-018-01 ?format=csv returns an Excel-ready CSV file', async () => {
    const { co } = await scenario();
    const res = await get(co, '/reports/trial-balance?from=2027-01-01&to=2027-01-31&format=csv');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="balance_2027-01-01_2027-01-31.csv"',
    );
    const lines = res.body.split('\r\n');
    expect(lines[0]).toBe(
      '\uFEFFCompte;Libellé;Solde initial débit;Solde initial crédit;Mouvements débit;Mouvements crédit;Solde final débit;Solde final crédit',
    );
    expect(lines).toContain(
      '4111;Clients - ventes de biens ou de prestations de services;;;1190,000;0,000;1190,000;',
    );
    expect(lines.at(-2)).toBe(';Total;0,000;0,000;1785,000;1785,000;1785,000;1785,000');
  });

  it('general ledger and journal CSVs carry their account or journal code in the file name', async () => {
    const { co } = await scenario();
    const gl = await get(
      co,
      `/reports/general-ledger?accountId=${co.account('4111')}&from=2027-01-01&to=2027-12-31&format=csv`,
    );
    expect(gl.headers['content-disposition']).toContain(
      'grand-livre-4111_2027-01-01_2027-12-31.csv',
    );
    expect(gl.body.split('\r\n')[2]).toBe(
      '10/01/2027;VT;VT-2027-0001;4111;Facture 1;1190,000;;1190,000',
    );
    const jl = await get(
      co,
      `/reports/journal?journalId=${co.journal('AC')}&from=2027-01-01&to=2027-12-31&format=csv`,
    );
    expect(jl.headers['content-disposition']).toContain('journal-AC_');
    expect(jl.body).toContain('AC-2027-0001;20/01/2027;Fournitures;606;');
  });

  it('JSON by default; a bad range or an unknown account is refused', async () => {
    const { co } = await scenario();
    const tb = await get(co, '/reports/trial-balance?from=2027-01-01&to=2027-12-31');
    expect(tb.json().totals.debit).toBe('2975.000');
    const reversed = await get(co, '/reports/trial-balance?from=2027-02-01&to=2027-01-01');
    expect(reversed.statusCode).toBe(400);
    expect(reversed.json().code).toBe('INVALID_RANGE');
    expect((await get(co, '/reports/trial-balance?from=2027-02-30&to=2027-03-01')).statusCode).toBe(
      400,
    );
    const unknown = await get(
      co,
      '/reports/general-ledger?accountId=00000000-0000-0000-0000-000000000000&from=2027-01-01&to=2027-12-31',
    );
    expect(unknown.statusCode).toBe(404);
  });

  it('requires a session', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/reports/trial-balance?from=2027-01-01&to=2027-01-31',
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('PDF export', () => {
  const get = (co: Co, url: string) =>
    app.inject({ method: 'GET', url, headers: { cookie: co.cookie } });
  const text = async (body: Buffer) => {
    const parser = new PDFParse({ data: new Uint8Array(body) });
    try {
      return (await parser.getText()).text;
    } finally {
      await parser.destroy();
    }
  };

  it('I-019-01 ?format=pdf returns a PDF file', async () => {
    const { co } = await scenario();
    const res = await get(co, '/reports/trial-balance?from=2027-01-01&to=2027-12-31&format=pdf');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="balance_2027-01-01_2027-12-31.pdf"',
    );
    expect(res.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('I-019-02 the PDF names the company, its matricule fiscal and the period', async () => {
    const { co } = await scenario();
    const company = (await get(co, '/company')).json();
    const tb = await text(
      (await get(co, '/reports/trial-balance?from=2027-01-01&to=2027-01-31&format=pdf')).rawPayload,
    );
    expect(tb).toContain(company.name);
    expect(tb).toContain(`Matricule fiscal : ${company.matriculeFiscal}`);
    expect(tb).toContain('Période du 01/01/2027 au 31/01/2027');
    expect(tb).toContain('Balance générale');
    expect(tb).toContain('1 785,000');
    expect(tb).toMatch(/Page 1 \/ 1/);

    const gl = await text(
      (
        await get(
          co,
          `/reports/general-ledger?accountId=${co.account('4111')}&from=2027-01-01&to=2027-12-31&format=pdf`,
        )
      ).rawPayload,
    );
    expect(gl).toContain('Compte 4111');
    expect(gl).toContain('VT-2027-0001');
    expect(gl).toContain('Total et solde final');

    const jl = await text(
      (
        await get(
          co,
          `/reports/journal?journalId=${co.journal('AC')}&from=2027-01-01&to=2027-12-31&format=pdf`,
        )
      ).rawPayload,
    );
    expect(jl).toContain('AC - Achats');
    expect(jl).toContain('Fournitures');
  });

  it('a period without entries still gives a PDF that says so', async () => {
    const co = await ledgerCompany(app, t);
    const res = await get(co, '/reports/trial-balance?from=2027-03-01&to=2027-03-31&format=pdf');
    expect(await text(res.rawPayload)).toContain(
      'Aucune écriture comptabilisée sur cette période.',
    );
  });
});
