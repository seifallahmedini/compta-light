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
