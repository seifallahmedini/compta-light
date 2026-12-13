import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DocumentView, Entry } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { CAFE_TICKET_READING, createFakeReader } from '../src/ai/fake.js';
import { auditEvents, journalEntries, rsCertificates } from '../src/db/schema/index.js';
import { withTenant } from '../src/db/withTenant.js';
import { monthRsSales } from '../src/modules/month/rs.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { testConfig } from './helpers.js';
import { ledgerCompany } from './ledger-fixtures.js';

let t: TestDatabase;
let app: App;
beforeAll(async () => {
  t = await createTestDatabase();
  app = await buildApp({
    config: testConfig(t.url),
    pool: t.pool,
    ai: createFakeReader(() => CAFE_TICKET_READING),
  });
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await t.close();
});

type Co = Awaited<ReturnType<typeof ledgerCompany>>;
const call = (co: Co, method: string, url: string, payload?: object) =>
  app.inject({ method: method as 'GET', url, headers: { cookie: co.cookie }, payload });
const upload = (co: Co, query: string, tag: string) => {
  const boundary = '----k' + Math.random().toString(16).slice(2);
  return app.inject({
    method: 'POST',
    url: `/documents${query}`,
    headers: { cookie: co.cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${tag}.pdf"\r\nContent-Type: application/pdf\r\n\r\n`,
      ),
      Buffer.from(`%PDF-1.4\n% synthetic ${tag}\n%%EOF\n`),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
};
const certificate = async (co: Co, tag: string, month = '2027-03') =>
  (await upload(co, `?kind=rs_certificate&month=${month}`, tag)).json() as DocumentView;

let ref = 0;
/** A posted sale with a retenue booked on it (the customer withheld). */
async function saleWithRs(co: Co, partnerId: string, date = '2027-03-10') {
  const res = await call(co, 'POST', '/entries/quick', {
    kind: 'sale',
    date,
    reference: `V-${++ref}`,
    partnerId,
    lines: [{ accountId: co.account('705'), ht: '1000', taxCode: 'TVA19' }],
    stamp: '1',
    rsCode: 'RS_HON_3',
  });
  if (res.statusCode !== 201) throw new Error(res.body);
  const entry: Entry = res.json();
  expect((await call(co, 'POST', `/entries/${entry.id}/post`)).statusCode).toBe(200);
  return entry;
}
const client = async (co: Co, name: string, mf?: string) =>
  (await call(co, 'POST', '/partners', { kind: 'client', name, matriculeFiscal: mf })).json() as {
    id: string;
  };
const rsSales = (co: Co, month: string) =>
  withTenant(t.db, co.tenantId, (tx) => monthRsSales(tx, month));

describe('RS booked on the month’s sales', () => {
  it('lists posted sales with a retenue, per customer, without reversed ones', async () => {
    const co = await ledgerCompany(app, t);
    const a = await client(co, 'Client A');
    const kept = await saleWithRs(co, a.id);
    const gone = await saleWithRs(co, a.id, '2027-03-12');
    expect(
      (await call(co, 'POST', `/entries/${gone.id}/reverse`, { date: '2027-03-13' })).statusCode,
    ).toBe(201);
    await saleWithRs(co, a.id, '2027-04-02');
    const sales = await rsSales(co, '2027-03');
    expect(sales.map((s) => s.entryId)).toEqual([kept.id]);
    expect(sales[0]).toMatchObject({
      partnerId: a.id,
      partnerName: 'Client A',
      date: '2027-03-10',
    });
    expect(Number(sales[0]!.amount)).toBeGreaterThan(0);
  });
});

describe('confirming a certificate', () => {
  const body = (over: object = {}) => ({
    payerName: 'Société Lac Informatique',
    payerMf: '7654321C/A/M/000',
    month: '2027-03',
    date: '2027-03-20',
    reference: 'RS-1',
    base: '1000.000',
    rateBp: 150,
    amount: '15.000',
    ...over,
  });

  it('I-806 stores the certificate, audits it and creates no entry', async () => {
    const co = await ledgerCompany(app, t);
    const doc = await certificate(co, 'ok');
    const entriesBefore = await t.db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(eq(journalEntries.tenantId, co.tenantId));
    const res = await call(co, 'POST', `/documents/${doc.id}/confirm-certificate`, body());
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      payerName: 'Société Lac Informatique',
      month: '2027-03',
      base: '1000.000',
      rateBp: 150,
      amount: '15.000',
      entryId: null,
    });
    // The payer became a client.
    const partners = (await call(co, 'GET', '/partners')).json() as {
      name: string;
      kind: string;
    }[];
    expect(partners).toContainEqual(
      expect.objectContaining({ name: 'Société Lac Informatique', kind: 'client' }),
    );
    const entriesAfter = await t.db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(eq(journalEntries.tenantId, co.tenantId));
    expect(entriesAfter).toHaveLength(entriesBefore.length);
    const events = await t.db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(and(eq(auditEvents.tenantId, co.tenantId), eq(auditEvents.targetId, doc.id)));
    expect(events.map((e) => e.action)).toContain('certificate.confirmed');
    // It cannot be confirmed twice.
    const again = await call(co, 'POST', `/documents/${doc.id}/confirm-certificate`, body());
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('CERTIFICATE_ALREADY_CONFIRMED');
  });

  it('refuses an amount that is not base × rate, and other kinds of document', async () => {
    const co = await ledgerCompany(app, t);
    const doc = await certificate(co, 'bad');
    const res = await call(
      co,
      'POST',
      `/documents/${doc.id}/confirm-certificate`,
      body({ amount: '20.000' }),
    );
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('CERTIFICATE_AMOUNT_MISMATCH');
    const statement = (
      await upload(co, '?kind=bank_statement&month=2027-03', 'st')
    ).json() as DocumentView;
    const wrong = await call(co, 'POST', `/documents/${statement.id}/confirm-certificate`, body());
    expect(wrong.statusCode).toBe(409);
    expect(wrong.json().code).toBe('DOCUMENT_NOT_A_CERTIFICATE');
  });

  it('I-807 links to a posted sale with a retenue, and to nothing else', async () => {
    const co = await ledgerCompany(app, t);
    const a = await client(co, 'Client A');
    const sale = await saleWithRs(co, a.id);
    const [booked] = await rsSales(co, '2027-03');
    const doc = await certificate(co, 'link');
    const ok = await call(
      co,
      'POST',
      `/documents/${doc.id}/confirm-certificate`,
      body({
        payerPartnerId: a.id,
        payerName: 'Client A',
        payerMf: null,
        entryId: sale.id,
      }),
    );
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json().entryId).toBe(sale.id);
    expect(booked!.entryId).toBe(sale.id);

    const purchase = await call(co, 'POST', '/entries/quick', {
      kind: 'purchase',
      date: '2027-03-11',
      reference: 'A-1',
      lines: [{ accountId: co.account('622'), ht: '100', taxCode: 'TVA19' }],
    });
    const notSale = await certificate(co, 'link2');
    const refused = await call(
      co,
      'POST',
      `/documents/${notSale.id}/confirm-certificate`,
      body({
        entryId: (purchase.json() as Entry).id,
      }),
    );
    expect(refused.statusCode).toBe(409);
    expect(refused.json().code).toBe('ENTRY_NOT_RS_SALE');

    const other = await ledgerCompany(app, t);
    const b = await client(other, 'Client B');
    const foreign = await saleWithRs(other, b.id);
    const third = await certificate(co, 'link3');
    const cross = await call(
      co,
      'POST',
      `/documents/${third.id}/confirm-certificate`,
      body({ entryId: foreign.id }),
    );
    expect(cross.statusCode).toBe(409);
    expect(cross.json().code).toBe('ENTRY_NOT_RS_SALE');
  });

  it('the proposal offers the customer and the month’s sales with a retenue', async () => {
    const co = await ledgerCompany(app, t);
    expect((await call(co, 'PUT', '/owner/ai-settings', { enabled: true })).statusCode).toBe(200);
    const a = await client(co, 'Société Lac Informatique', '7654321C/A/M/000');
    const sale = await saleWithRs(co, a.id);
    await saleWithRs(co, (await client(co, 'Autre client')).id, '2027-03-11');
    const doc = await certificate(co, 'prop');
    expect((await call(co, 'POST', `/documents/${doc.id}/read`)).statusCode).toBe(200);
    const res = await call(co, 'GET', `/documents/${doc.id}/certificate-proposal`);
    expect(res.statusCode, res.body).toBe(200);
    const p = res.json();
    expect(p.payer).toEqual({ partnerId: a.id, name: 'Société Lac Informatique' });
    expect(p.month).toBe('2027-03');
    expect(p.candidates.map((c: { entryId: string }) => c.entryId)).toEqual([sale.id]);
    expect(p.reading.amount.value).toBe('15.000');
  });

  it('discarding a confirmed certificate removes it', async () => {
    const co = await ledgerCompany(app, t);
    const doc = await certificate(co, 'drop');
    await call(co, 'POST', `/documents/${doc.id}/confirm-certificate`, body());
    expect((await call(co, 'POST', `/documents/${doc.id}/discard`)).statusCode).toBe(200);
    const left = await withTenant(t.db, co.tenantId, (tx) => tx.select().from(rsCertificates));
    expect(left).toEqual([]);
  });
});
