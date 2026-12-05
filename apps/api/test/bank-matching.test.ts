import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Entry, Partner } from '@compta/domain';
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

async function importStatement(co: Co, pdf: Buffer, ledgerCode: string) {
  const boundary = '----m' + Math.random().toString(16).slice(2);
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="r.pdf"\r\nContent-Type: application/pdf\r\n\r\n`,
    ),
    pdf,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const preview = (
    await app.inject({
      method: 'POST',
      url: '/imports/bank',
      headers: { cookie: co.cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    })
  ).json();
  const done = (
    await call(co, 'POST', `/imports/${preview.importId}/confirm-bank`, {
      accountId: co.account(ledgerCode),
    })
  ).json();
  return (await call(co, 'GET', `/bank-accounts/${done.bankAccountId}/lines`)).json() as {
    id: string;
    label: string;
    amount: string;
    status: string;
    rate: string | null;
  }[];
}

async function invoice(
  co: Co,
  kind: 'sale' | 'purchase',
  partner: string,
  ht: string,
  taxCode = 'TVA19',
) {
  const p: Partner = (
    await call(co, 'POST', '/partners', {
      kind: kind === 'sale' ? 'client' : 'supplier',
      name: partner,
    })
  ).json();
  const draft: Entry = (
    await call(co, 'POST', '/entries/quick', {
      kind,
      date: '2027-03-01',
      reference: `F-${partner.slice(0, 4)}`,
      partnerId: p.id,
      lines: [{ accountId: co.account(kind === 'sale' ? '705' : '604'), ht, taxCode }],
    })
  ).json();
  return (await call(co, 'POST', `/entries/${draft.id}/post`)).json() as Entry;
}

/** A company with a customer and a supplier invoice, a dinar and a USD statement. */
async function scenario() {
  const co = await ledgerCompany(app, t);
  const sale = await invoice(co, 'sale', 'Atelier Ben Salah', '970'); // TTC 1154.300
  const steg = await invoice(co, 'purchase', 'STEG', '71.008'); // TTC 84.500
  const acme = await invoice(co, 'sale', 'Acme Inc', '15000', 'EXO'); // export, 15000.000
  const tnd = await importStatement(
    co,
    await biatPdf({
      opening: '1 250,000',
      closing: '51 747,900',
      lines: [
        {
          date: '03/03/2027',
          label: 'VIREMENT RECU ATELIER BEN SALAH',
          ref: 'FT1',
          value: '03/03/2027',
          credit: '1 154,300',
        },
        {
          date: '05/03/2027',
          label: 'PRLV STEG FACTURE 0322',
          ref: 'PR2',
          value: '05/03/2027',
          debit: '84,500',
        },
        {
          date: '19/03/2027',
          label: 'VENTE DEVISES',
          ref: 'FX3',
          value: '19/03/2027',
          credit: '49 440,000',
        },
        {
          date: '31/03/2027',
          label: 'COMMISSION TENUE DE COMPTE',
          ref: 'CM4',
          value: '31/03/2027',
          debit: '11,900',
        },
      ],
    }),
    '5321',
  );
  const usd = await importStatement(
    co,
    await biatPdf({
      iban: 'TN5908000000099999999912',
      currency: 'USD',
      opening: '16 404,00',
      closing: '5 294,00',
      lines: [
        {
          date: '19/03/2027',
          label: 'ACHAT NEGOCIE SUR LE MARCHE',
          ref: 'FT5',
          value: '19/03/2027',
          debit: '16 000,00',
        },
        {
          date: '20/03/2027',
          label: 'VIREMENT ETRANGER RECU ACME',
          ref: 'FT6',
          value: '23/03/2027',
          credit: '4 890,00',
        },
      ],
    }),
    '5324',
  );
  const by = (rows: typeof tnd, text: string) => rows.find((r) => r.label.includes(text))!;
  return { co, sale, steg, acme, tnd, usd, by };
}

const entry = async (co: Co, id: string) =>
  (await call(co, 'GET', `/entries/${id}`)).json() as Entry;
const rows = (e: Entry) => e.lines.map((l) => [l.accountCode, l.debit, l.credit]);

describe('bank matching', () => {
  it('I-027-01 suggests the invoice, settles it with a posted BQ entry and letters both lines', async () => {
    const { co, sale, tnd, by } = await scenario();
    const line = by(tnd, 'BEN SALAH');
    const s = (await call(co, 'GET', `/bank-lines/${line.id}/suggestions`)).json();
    expect(s.suggestions[0]).toMatchObject({
      item: { entryNumber: sale.number, amount: '1154.300' },
      reasons: ['AMOUNT', 'NAME', 'DATE'],
    });

    const res = await call(co, 'POST', `/bank-lines/${line.id}/match`, {
      itemLineIds: [s.suggestions[0].item.lineId],
    });
    expect(res.statusCode, res.body).toBe(201);
    const e = await entry(co, res.json().entryId);
    expect(e).toMatchObject({ status: 'posted', journal: { code: 'BQ' }, date: '2027-03-03' });
    expect(e.label).toContain(`Encaissement ${sale.number} Atelier Ben Salah`);
    expect(rows(e)).toEqual([
      ['5321', '1154.300', null],
      ['4111', null, '1154.300'],
    ]);

    // The invoice is settled: no longer proposed, and the line is matched.
    const again = (await call(co, 'GET', `/bank-lines/${by(tnd, 'STEG').id}/suggestions`)).json();
    expect(again.openItems.map((i: { entryNumber: string }) => i.entryNumber)).not.toContain(
      sale.number,
    );
    const lines = (await call(co, 'GET', `/bank-accounts/${s.line.bankAccountId}/lines`)).json();
    expect(lines.find((l: { id: string }) => l.id === line.id)).toMatchObject({
      status: 'matched',
    });
  });

  it('refuses a dinar amount that does not match, and an invoice already settled', async () => {
    const { co, steg, tnd, by } = await scenario();
    const s = (await call(co, 'GET', `/bank-lines/${by(tnd, 'STEG').id}/suggestions`)).json();
    const stegItem = s.openItems.find(
      (i: { entryNumber: string }) => i.entryNumber === steg.number,
    );
    const wrong = await call(co, 'POST', `/bank-lines/${by(tnd, 'COMMISSION').id}/match`, {
      itemLineIds: [stegItem.lineId],
    });
    expect(wrong.json().code).toBe('AMOUNT_MISMATCH');
    expect(
      (
        await call(co, 'POST', `/bank-lines/${by(tnd, 'STEG').id}/match`, {
          itemLineIds: [stegItem.lineId],
        })
      ).statusCode,
    ).toBe(201);
    const twice = await call(co, 'POST', `/bank-lines/${by(tnd, 'VENTE DEVISES').id}/match`, {
      itemLineIds: [stegItem.lineId],
    });
    expect(twice.json().code).toBe('ITEM_NOT_OPEN');
  });

  it('I-027-02 bank fees go to 6278 with their VAT split out', async () => {
    const { co, tnd, by } = await scenario();
    const res = await call(co, 'POST', `/bank-lines/${by(tnd, 'COMMISSION').id}/assign`, {
      accountId: co.account('6278'),
      vatCode: 'TVA19',
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(rows(await entry(co, res.json().entryId))).toEqual([
      ['5321', null, '11.900'],
      ['6278', '10.000', null],
      ['43666', '1.900', null],
    ]);
  });

  it('review fix: two clicks at once on the same operation book it once', async () => {
    const { co, tnd, by, sale } = await scenario();
    const fees = by(tnd, 'COMMISSION');
    const body = { accountId: co.account('6278'), vatCode: 'TVA19' };
    const [a, b] = await Promise.all([
      call(co, 'POST', `/bank-lines/${fees.id}/assign`, body),
      call(co, 'POST', `/bank-lines/${fees.id}/assign`, body),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
    const bq = await t.pool.query(
      `select count(*)::int as n from journal_entries where tenant_id = $1 and source_type = 'bank' and label like '%COMMISSION%'`,
      [co.tenantId],
    );
    expect(bq.rows[0].n).toBe(1);

    // Same for a match.
    const line = by(tnd, 'BEN SALAH');
    const s = (await call(co, 'GET', `/bank-lines/${line.id}/suggestions`)).json();
    const match = { itemLineIds: [s.suggestions[0].item.lineId] };
    const [m1, m2] = await Promise.all([
      call(co, 'POST', `/bank-lines/${line.id}/match`, match),
      call(co, 'POST', `/bank-lines/${line.id}/match`, match),
    ]);
    expect([m1.statusCode, m2.statusCode].sort()).toEqual([201, 409]);
    expect(sale.number).toBeTruthy();
  });

  it('review fix: a bank entry or a settled invoice is not reversed from the entries screen', async () => {
    const { co, tnd, by, sale } = await scenario();
    const line = by(tnd, 'BEN SALAH');
    const s = (await call(co, 'GET', `/bank-lines/${line.id}/suggestions`)).json();
    const m = await call(co, 'POST', `/bank-lines/${line.id}/match`, {
      itemLineIds: [s.suggestions[0].item.lineId],
    });
    const bq = (await entry(co, m.json().entryId)) as Entry;

    const r1 = await call(co, 'POST', `/entries/${bq.id}/reverse`, { date: '2027-03-31' });
    expect(r1.statusCode).toBe(409);
    expect(r1.json().code).toBe('BANK_MATCHED');
    const r2 = await call(co, 'POST', `/entries/${sale.id}/reverse`, { date: '2027-03-31' });
    expect(r2.statusCode).toBe(409);
    expect(r2.json()).toMatchObject({ code: 'LETTERED', details: { settledBy: bq.number } });

    // Undoing the match from the bank screen still works, and then the invoice can be reversed.
    expect((await call(co, 'POST', `/bank-lines/${line.id}/unmatch`)).statusCode).toBe(200);
    expect(
      (await call(co, 'POST', `/entries/${sale.id}/reverse`, { date: '2027-03-31' })).statusCode,
    ).toBe(201);
  });

  it('I-027-03 an FX sale pairs the USD and dinar operations, and its rate is remembered', async () => {
    const { co, tnd, usd, by } = await scenario();
    const out = by(usd, 'ACHAT NEGOCIE');
    const s = (await call(co, 'GET', `/bank-lines/${out.id}/suggestions`)).json();
    expect(s.transfers.map((x: { label: string }) => x.label)).toEqual(['VENTE DEVISES']);
    const res = await call(co, 'POST', `/bank-lines/${out.id}/transfer`, {
      otherLineId: by(tnd, 'VENTE DEVISES').id,
    });
    expect(res.statusCode, res.body).toBe(201);
    const e = await entry(co, res.json().entryId);
    expect(rows(e)).toEqual([
      ['5321', '49440.000', null],
      ['5324', null, '49440.000'],
    ]);
    // The rate implied by the sale (49 440 / 16 000) is proposed for the next USD operation.
    const next = (await call(co, 'GET', `/bank-lines/${by(usd, 'ACME').id}/suggestions`)).json();
    expect(next.rateHint).toBe('3.09');
  });

  it('I-027-04 a USD receipt settles a dinar invoice; the difference is an exchange gain', async () => {
    const { co, acme, usd, by } = await scenario();
    const line = by(usd, 'ACME');
    const s = (await call(co, 'GET', `/bank-lines/${line.id}/suggestions?rate=3.1`)).json();
    expect(s.suggestions[0]).toMatchObject({
      item: { entryNumber: acme.number },
      reasons: ['AMOUNT_APPROX', 'NAME'],
    });
    expect(
      (
        await call(co, 'POST', `/bank-lines/${line.id}/match`, {
          itemLineIds: [s.suggestions[0].item.lineId],
        })
      ).json().code,
    ).toBe('RATE_REQUIRED');
    const res = await call(co, 'POST', `/bank-lines/${line.id}/match`, {
      itemLineIds: [s.suggestions[0].item.lineId],
      rate: '3.1',
    });
    expect(res.json().exchange).toBe('159.000');
    expect(rows(await entry(co, res.json().entryId))).toEqual([
      ['5324', '15159.000', null],
      ['4111', null, '15000.000'],
      ['756', null, '159.000'],
    ]);
  });

  it('I-027-05 undoing a match reverses the entry and reopens the invoice and the operation', async () => {
    const { co, sale, tnd, by } = await scenario();
    const line = by(tnd, 'BEN SALAH');
    const s = (await call(co, 'GET', `/bank-lines/${line.id}/suggestions`)).json();
    const matched = (
      await call(co, 'POST', `/bank-lines/${line.id}/match`, {
        itemLineIds: [s.suggestions[0].item.lineId],
      })
    ).json();
    const undo = await call(co, 'POST', `/bank-lines/${line.id}/unmatch`);
    expect(undo.statusCode, undo.body).toBe(200);
    const original = await entry(co, matched.entryId);
    expect(original.reversedById).toBe(undo.json().reversalId);
    const again = (await call(co, 'GET', `/bank-lines/${line.id}/suggestions`)).json();
    expect(again.line.status).toBe('unmatched');
    expect(again.suggestions[0].item.entryNumber).toBe(sale.number);
  });

  it('ignores and restores an operation; other companies cannot touch it', async () => {
    const { co, tnd, by } = await scenario();
    const other = await ledgerCompany(app, t);
    const line = by(tnd, 'COMMISSION');
    expect((await call(other, 'POST', `/bank-lines/${line.id}/ignore`)).statusCode).toBe(404);
    expect((await call(co, 'POST', `/bank-lines/${line.id}/ignore`)).statusCode).toBe(204);
    expect(
      (
        await call(co, 'POST', `/bank-lines/${line.id}/assign`, { accountId: co.account('6278') })
      ).json().code,
    ).toBe('BANK_LINE_DONE');
    expect((await call(co, 'POST', `/bank-lines/${line.id}/unmatch`)).statusCode).toBe(200);
    expect((await call(co, 'GET', `/bank-lines/${line.id}/suggestions`)).json().line.status).toBe(
      'unmatched',
    );
  });
});
