import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Dashboard, Entry } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { testConfig } from './helpers.js';
import { ledgerCompany } from './ledger-fixtures.js';
import { biatPdf } from './biat-pdf.js';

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
export const dashboard = async (co: Co, today: string) => {
  const res = await call(co, 'GET', `/dashboard?today=${today}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as Dashboard;
};

const upload = (co: Co, filename: string, content: Buffer, url: string, type: string) => {
  const boundary = '----d' + Math.random().toString(16).slice(2);
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
    ),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return app.inject({
    method: 'POST',
    url,
    headers: { cookie: co.cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload,
  });
};
const teif = readFileSync(
  fileURLToPath(
    new URL('../../../packages/domain/test/fixtures/teif/v188-simple.xml', import.meta.url),
  ),
);

export const sale = (co: Co, date: string, ht = '1000') => ({
  kind: 'sale',
  date,
  reference: `FV-${date}-${Math.random().toString(16).slice(2, 6)}`,
  partnerName: 'Client comptoir',
  lines: [{ accountId: co.account('705'), ht, taxCode: 'TVA19' }],
  stamp: '1',
});
const draft = async (co: Co, date: string) =>
  (await call(co, 'POST', '/entries/quick', sale(co, date))).json() as Entry;
const posted = async (co: Co, date: string) => {
  const e = await draft(co, date);
  expect((await call(co, 'POST', `/entries/${e.id}/post`)).statusCode).toBe(200);
  return e;
};

describe('GET /dashboard: to-do and declaration', () => {
  it('I-321 a fresh company has nothing to do', async () => {
    const co = await ledgerCompany(app, t);
    const d = await dashboard(co, '2027-02-05');
    expect(d).toMatchObject({
      today: '2027-02-05',
      hasCurrentFiscalYear: true,
      drafts: 0,
      teifPending: 0,
      bankAccounts: [],
      declaration: {
        month: '2027-01',
        dueDate: '2027-02-28',
        daysLeft: 23,
        status: 'open',
        draftCount: 0,
        earlierOpenMonths: [],
        warnings: 0,
      },
    });
    expect((await dashboard(co, '2028-02-05')).hasCurrentFiscalYear).toBe(false);
    expect((await dashboard(co, '2028-02-05')).declaration.status).toBe('none');
  });

  it('I-322 drafts are counted, those of the month to declare apart', async () => {
    const co = await ledgerCompany(app, t);
    await draft(co, '2027-01-20');
    await draft(co, '2027-02-03');
    const d = await dashboard(co, '2027-02-05');
    expect(d.drafts).toBe(2);
    expect(d.declaration.draftCount).toBe(1);
  });

  it('I-323 an El Fatoora file is pending until it is booked', async () => {
    const co = await ledgerCompany(app, t, { matriculeFiscal: '7654321C/A/M/000' });
    const res = await upload(co, 'f.xml', teif, '/imports/teif', 'text/xml');
    expect(res.statusCode, res.body).toBe(201);
    expect((await dashboard(co, '2027-02-05')).teifPending).toBe(1);
    await call(co, 'POST', `/imports/${res.json().importId}/confirm`, {
      accountId: null,
      rememberAccount: false,
      post: false,
    });
    const d = await dashboard(co, '2027-02-05');
    expect(d.teifPending).toBe(0);
    expect(d.drafts).toBe(1);
  });

  it('I-324 unmatched bank lines are counted per bank account', async () => {
    const co = await ledgerCompany(app, t);
    const pdf = await biatPdf({
      opening: '1 000,000',
      closing: '1 090,000',
      lines: [
        {
          date: '03/03/2027',
          label: 'VIREMENT RECU',
          ref: 'A1',
          value: '03/03/2027',
          credit: '100,000',
        },
        { date: '05/03/2027', label: 'PRLV STEG', ref: 'A2', value: '05/03/2027', debit: '5,000' },
        { date: '31/03/2027', label: 'COMMISSION', ref: 'A3', value: '31/03/2027', debit: '5,000' },
      ],
    });
    const preview = (await upload(co, 'r.pdf', pdf, '/imports/bank', 'application/pdf')).json();
    const done = (
      await call(co, 'POST', `/imports/${preview.importId}/confirm-bank`, {
        accountId: co.account('5321'),
      })
    ).json();
    const lines = (await call(co, 'GET', `/bank-accounts/${done.bankAccountId}/lines`)).json();
    await call(co, 'POST', `/bank-lines/${lines[2].id}/ignore`);
    const d = await dashboard(co, '2027-04-05');
    expect(d.bankAccounts).toEqual([
      { id: done.bankAccountId, label: expect.any(String), unmatched: 2 },
    ]);
  });

  it('I-325 earlier open months with entries must be declared first', async () => {
    const co = await ledgerCompany(app, t);
    await posted(co, '2027-01-15');
    await posted(co, '2027-02-10');
    const d = await dashboard(co, '2027-03-05');
    expect(d.declaration).toMatchObject({ month: '2027-02', earlierOpenMonths: ['2027-01'] });
  });

  it('I-326 another company’s items are not counted', async () => {
    const a = await ledgerCompany(app, t);
    const b = await ledgerCompany(app, t);
    await draft(a, '2027-01-20');
    expect((await dashboard(b, '2027-02-05')).drafts).toBe(0);
  });
});

const purchase = (co: Co, date: string, ht: string, rsCode: string | null = null) => ({
  kind: 'purchase',
  date,
  reference: `FA-${date}-${Math.random().toString(16).slice(2, 6)}`,
  partnerName: 'Cabinet Ben Ali',
  lines: [{ accountId: co.account('604'), ht, taxCode: 'TVA19' }],
  stamp: null,
  rsCode,
});
const post = async (co: Co, body: object) => {
  const e = (await call(co, 'POST', '/entries/quick', body)).json() as Entry;
  const res = await call(co, 'POST', `/entries/${e.id}/post`);
  expect(res.statusCode, res.body).toBe(200);
  return e;
};

describe('GET /dashboard: figures', () => {
  it('I-331 what clients owe, as on the trial balance', async () => {
    const co = await ledgerCompany(app, t);
    await post(co, sale(co, '2027-01-15'));
    const d = await dashboard(co, '2027-02-05');
    expect(d.figures.clients).toBe('1191.000');
    const tb = (
      await call(co, 'GET', '/reports/trial-balance?from=2027-01-01&to=2027-02-05')
    ).json() as { classes: { rows: { code: string; closingDebit: string | null }[] }[] };
    const row = tb.classes.flatMap((c) => c.rows).find((r) => r.code === '4111');
    expect(row?.closingDebit).toBe(d.figures.clients);
  });

  it('I-332 what is owed to suppliers', async () => {
    const co = await ledgerCompany(app, t);
    await post(co, purchase(co, '2027-01-15', '500'));
    expect((await dashboard(co, '2027-02-05')).figures.suppliers).toBe('595.000');
  });

  it('I-333 the bank balance counts each bank account once; cash apart', async () => {
    const co = await ledgerCompany(app, t);
    const od = (
      await call(co, 'POST', '/entries', {
        journalId: co.journal('OD'),
        date: '2027-01-02',
        label: 'Apport en capital',
        lines: [
          { accountId: co.account('5321'), debit: '10000', credit: null },
          { accountId: co.account('5411'), debit: '300', credit: null },
          { accountId: co.account('1011'), debit: null, credit: '10300' },
        ],
      })
    ).json() as Entry;
    expect((await call(co, 'POST', `/entries/${od.id}/post`)).statusCode).toBe(200);
    const pdf = await biatPdf({
      opening: '10 000,000',
      closing: '10 000,000',
      lines: [],
    });
    const preview = (await upload(co, 'r.pdf', pdf, '/imports/bank', 'application/pdf')).json();
    await call(co, 'POST', `/imports/${preview.importId}/confirm-bank`, {
      accountId: co.account('5321'),
    });
    const d = await dashboard(co, '2027-02-05');
    expect(d.figures.bank).toBe('10000.000');
    expect(d.figures.cash).toBe('300.000');
  });

  it('I-334 drafts and entries dated after today are left out', async () => {
    const co = await ledgerCompany(app, t);
    await draft(co, '2027-01-15');
    await post(co, sale(co, '2027-03-01'));
    expect((await dashboard(co, '2027-02-05')).figures.clients).toBe('0.000');
  });

  it('I-335 what is due on the 28th, or the TVA credit', async () => {
    const co = await ledgerCompany(app, t);
    await post(co, sale(co, '2027-01-10', '2000')); // TVA 380, timbre 1
    await post(co, purchase(co, '2027-01-12', '1000', 'RS_HON_3')); // TVA 190, RS 35.700
    expect((await dashboard(co, '2027-02-05')).figures.taxes).toEqual({
      tvaDue: '190.000',
      tvaCredit: '0.000',
      withheld: '35.700',
      stampDuty: '1.000',
      toPay: '226.700',
    });
    await post(co, purchase(co, '2027-02-12', '1000', 'RS_HON_3'));
    expect((await dashboard(co, '2027-03-05')).figures.taxes).toEqual({
      tvaDue: '0.000',
      tvaCredit: '190.000',
      withheld: '35.700',
      stampDuty: '0.000',
      toPay: '35.700',
    });
  });
});
