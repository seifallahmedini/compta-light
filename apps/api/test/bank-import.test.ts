import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { testConfig } from './helpers.js';
import { ledgerCompany } from './ledger-fixtures.js';
import { biatPdf, type FakeLine } from './biat-pdf.js';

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

function upload(co: Co, filename: string, content: Buffer, type = 'application/pdf') {
  const boundary = '----bank' + Math.random().toString(16).slice(2);
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
    ),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return app.inject({
    method: 'POST',
    url: '/imports/bank',
    headers: { cookie: co.cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload,
  });
}

const march: FakeLine[] = [
  {
    date: '03/03/2027',
    label: 'VIREMENT RECU ATELIER BEN SALAH',
    ref: 'FT27062000000001',
    value: '03/03/2027',
    credit: '1 154,300',
  },
  {
    date: '05/03/2027',
    label: 'PRLV STEG FACTURE 0322',
    ref: 'PR27064000000002',
    value: '05/03/2027',
    debit: '84,500',
  },
];
const marchPdf = () => biatPdf({ opening: '1 250,000', closing: '2 319,800', lines: march });

describe('bank statement import', () => {
  it('reads a statement, creates the bank account on confirm and stores its operations', async () => {
    const co = await ledgerCompany(app, t);
    const res = await upload(co, 'releve-mars.pdf', await marchPdf());
    expect(res.statusCode, res.body).toBe(201);
    const preview = res.json();
    expect(preview).toMatchObject({
      bankAccount: null,
      suggestedName: 'BIAT TND 5678',
      newLines: 2,
      review: ['NEW_ACCOUNT'],
      statement: {
        iban: 'TN5908000000071234567812',
        currency: 'TND',
        periodFrom: '2027-03-01',
        openingBalance: '1250.000',
        closingBalance: '2319.800',
        holder: 'SOCIETE EXEMPLE SARL',
      },
    });
    expect(preview.lines.map((l: { amount: string }) => l.amount)).toEqual(['1154.300', '-84.500']);
    expect((await call(co, 'GET', '/bank-accounts')).json()).toEqual([]);

    const missing = await call(co, 'POST', `/imports/${preview.importId}/confirm-bank`, {});
    expect(missing.json().code).toBe('BANK_ACCOUNT_REQUIRED');
    const wrong = await call(co, 'POST', `/imports/${preview.importId}/confirm-bank`, {
      accountId: co.account('606'),
    });
    expect(wrong.json().code).toBe('BANK_ACCOUNT_INVALID');

    const done = await call(co, 'POST', `/imports/${preview.importId}/confirm-bank`, {
      accountId: co.account('5321'),
      name: 'BIAT courant',
    });
    expect(done.statusCode, done.body).toBe(201);
    expect(done.json()).toMatchObject({ added: 2, skipped: 0 });

    const [account] = (await call(co, 'GET', '/bank-accounts')).json();
    expect(account).toMatchObject({
      name: 'BIAT courant',
      currency: 'TND',
      accountCode: '5321',
      lines: 2,
      unmatched: 2,
      statementBalance: '2319.800',
      statementDate: '2027-03-31',
    });
    const lines = (await call(co, 'GET', `/bank-accounts/${account.id}/lines`)).json();
    expect(
      lines.map((l: { label: string; amount: string; status: string }) => [
        l.label,
        l.amount,
        l.status,
      ]),
    ).toEqual([
      ['PRLV STEG FACTURE 0322', '-84.500', 'unmatched'],
      ['VIREMENT RECU ATELIER BEN SALAH', '1154.300', 'unmatched'],
    ]);
  });

  it('an overlapping statement only adds the operations not seen yet', async () => {
    const co = await ledgerCompany(app, t);
    const first = (await upload(co, 'a.pdf', await marchPdf())).json();
    await call(co, 'POST', `/imports/${first.importId}/confirm-bank`, {
      accountId: co.account('5321'),
    });

    // Same period re-exported later, with one more operation at the end of the month.
    const extended = await biatPdf({
      opening: '1 250,000',
      closing: '2 307,900',
      lines: [
        ...march,
        {
          date: '31/03/2027',
          label: 'COMMISSION TENUE DE COMPTE',
          ref: 'CM27090000000003',
          value: '31/03/2027',
          debit: '11,900',
        },
      ],
    });
    const preview = (await upload(co, 'b.pdf', extended)).json();
    expect(preview.bankAccount).toMatchObject({ name: 'BIAT TND 5678' });
    expect(preview.lines.map((l: { alreadyImported: boolean }) => l.alreadyImported)).toEqual([
      true,
      true,
      false,
    ]);
    expect(preview.review).toContain('ALREADY_IMPORTED');
    const done = (await call(co, 'POST', `/imports/${preview.importId}/confirm-bank`, {})).json();
    expect(done).toMatchObject({ added: 1, skipped: 2 });
  });

  it('flags a gap when a statement does not start where the previous one ended', async () => {
    const co = await ledgerCompany(app, t);
    const first = (await upload(co, 'a.pdf', await marchPdf())).json();
    await call(co, 'POST', `/imports/${first.importId}/confirm-bank`, {
      accountId: co.account('5321'),
    });
    const may = await biatPdf({
      from: '01/05/2027',
      to: '31/05/2027',
      opening: '2 000,000',
      closing: '2 100,000',
      lines: [
        {
          date: '10/05/2027',
          label: 'VERSEMENT',
          ref: 'VE1',
          value: '10/05/2027',
          credit: '100,000',
        },
      ],
    });
    const preview = (await upload(co, 'mai.pdf', may)).json();
    expect(preview.review).toContain('GAP');
    expect(preview.previousClosing).toBe('2319.800');
  });

  it('keeps a foreign-currency account in its currency', async () => {
    const co = await ledgerCompany(app, t);
    const usd = await biatPdf({
      iban: 'TN5908000000099999999912',
      currency: 'USD',
      opening: '16 404,00',
      closing: '5 294,00',
      lines: [
        {
          date: '19/03/2027',
          label: 'ACHAT NEGOCIE SUR LE MARCHE',
          ref: 'FT1',
          value: '19/03/2027',
          debit: '16 000,00',
        },
        {
          date: '20/03/2027',
          label: 'VIREMENT ETRANGER RECU',
          ref: 'FT2',
          value: '23/03/2027',
          credit: '4 890,00',
        },
      ],
    });
    const preview = (await upload(co, 'usd.pdf', usd)).json();
    expect(preview.review).toEqual(['NEW_ACCOUNT', 'CURRENCY']);
    await call(co, 'POST', `/imports/${preview.importId}/confirm-bank`, {
      accountId: co.account('5321'),
    });
    const [account] = (await call(co, 'GET', '/bank-accounts')).json();
    expect(account).toMatchObject({ currency: 'USD', statementBalance: '5294.000' });
  });

  it('refuses the same file twice, other files, and documents that are not BIAT statements', async () => {
    const co = await ledgerCompany(app, t);
    const pdf = await marchPdf();
    const first = (await upload(co, 'a.pdf', pdf)).json();
    await call(co, 'POST', `/imports/${first.importId}/confirm-bank`, {
      accountId: co.account('5321'),
    });
    expect((await upload(co, 'a.pdf', pdf)).json().code).toBe('DUPLICATE_FILE');
    expect((await upload(co, 'releve.csv', Buffer.from('a;b'), 'text/csv')).statusCode).toBe(415);
    const notBiat = await upload(
      co,
      'x.pdf',
      await biatPdf({ opening: '1,000', closing: '1,000', lines: [] }).then((b) =>
        Buffer.from(b.toString('latin1').replace('RELEV', 'XXXXX'), 'latin1'),
      ),
    );
    expect(notBiat.statusCode).toBe(422);
    expect((await upload(co, 'broken.pdf', Buffer.from('%PDF-1.4 garbage'))).json().code).toBe(
      'PDF_UNREADABLE',
    );
  });

  it('another company sees neither the accounts nor the lines', async () => {
    const a = await ledgerCompany(app, t);
    const b = await ledgerCompany(app, t);
    const p = (await upload(a, 'a.pdf', await marchPdf())).json();
    await call(a, 'POST', `/imports/${p.importId}/confirm-bank`, { accountId: a.account('5321') });
    const [account] = (await call(a, 'GET', '/bank-accounts')).json();
    expect((await call(b, 'GET', '/bank-accounts')).json()).toEqual([]);
    expect((await call(b, 'GET', `/bank-accounts/${account.id}/lines`)).json()).toEqual([]);
    expect((await call(b, 'POST', `/imports/${p.importId}/confirm-bank`, {})).statusCode).toBe(404);
  });
});
