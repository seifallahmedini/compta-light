import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DocumentView } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { auditEvents } from '../src/db/schema/index.js';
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

const upload = (co: Co, name: string, tag: string, query = '') => {
  const boundary = '----x' + Math.random().toString(16).slice(2);
  return app.inject({
    method: 'POST',
    url: `/documents${query}`,
    headers: { cookie: co.cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/pdf\r\n\r\n`,
      ),
      Buffer.from(`%PDF-1.4\n% synthetic ${tag}\n%%EOF\n`),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
};
const uploaded = async (co: Co, name: string, tag: string, query = '') => {
  const res = await upload(co, name, tag, query);
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as DocumentView;
};
const rowCount = async (sql: string, id: string) => (await t.pool.query(sql, [id])).rowCount ?? 0;
const lockMonth = async (co: Co, month: number) => {
  const years = (await call(co, 'GET', '/fiscal-years')).json();
  const period = years[0].periods.find((p: { month: number }) => p.month === month);
  const res = await call(co, 'POST', `/periods/${period.id}/lock`);
  expect(res.statusCode, res.body).toBe(200);
};
/** What the AI reader leaves on a receipt: the values it read, with their date. */
const setReading = (id: string, date: string) =>
  t.pool.query(
    `update documents set suggestions = jsonb_build_object(
       'date', jsonb_build_object('value', $2::text, 'text', $2::text),
       'totalTtc', jsonb_build_object('value', '31.000', 'text', '31,000'),
       'ai', jsonb_build_object('at', now(), 'model', 'm', 'outcome', 'ok', 'retried', false))
     where id = $1`,
    [id, date],
  );

describe('deleting a document', () => {
  it('removes the file and what was read from it, audits it, and frees the file', async () => {
    const co = await ledgerCompany(app, t);
    const doc = await uploaded(co, 'facture.pdf', 'del-1');
    await setReading(doc.id, '2027-03-10');

    const res = await call(co, 'DELETE', `/documents/${doc.id}`);
    expect(res.statusCode, res.body).toBe(204);
    expect(await rowCount('select 1 from documents where id = $1', doc.id)).toBe(0);
    expect((await call(co, 'GET', `/documents/${doc.id}`)).statusCode).toBe(404);

    const events = await t.db
      .select({ details: auditEvents.details })
      .from(auditEvents)
      .where(and(eq(auditEvents.targetId, doc.id), eq(auditEvents.action, 'document.deleted')));
    expect(events).toEqual([
      { details: { name: 'facture.pdf', kind: 'receipt', month: '2027-03' } },
    ]);

    // The same file can be sent again.
    expect((await upload(co, 'facture-copie.pdf', 'del-1')).statusCode).toBe(201);
  });

  it('removes a discarded document, which otherwise keeps refusing the same file', async () => {
    const co = await ledgerCompany(app, t);
    const doc = await uploaded(co, 'a.pdf', 'del-2');
    expect((await call(co, 'POST', `/documents/${doc.id}/discard`)).statusCode).toBe(200);
    expect((await upload(co, 'a-copie.pdf', 'del-2')).json().code).toBe('DOCUMENT_DUPLICATE');

    expect((await call(co, 'DELETE', `/documents/${doc.id}`)).statusCode).toBe(204);
    expect((await upload(co, 'a-copie.pdf', 'del-2')).statusCode).toBe(201);
  });

  it('removes the certificate saved from a certificate file', async () => {
    const co = await ledgerCompany(app, t);
    const doc = await uploaded(co, 'rs.pdf', 'del-3', '?kind=rs_certificate&month=2027-03');
    await t.pool.query(
      `insert into rs_certificates (tenant_id, document_id, payer_name, month, base, rate_bp, amount)
       values ($1, $2, 'Client SA', '2027-03', 1000, 300, 30)`,
      [co.tenantId, doc.id],
    );

    expect((await call(co, 'DELETE', `/documents/${doc.id}`)).statusCode).toBe(204);
    expect(await rowCount('select 1 from rs_certificates where document_id = $1', doc.id)).toBe(0);
  });

  it('refuses a document that justifies an entry: it must be detached first', async () => {
    const co = await ledgerCompany(app, t);
    const doc = await uploaded(co, 'p.pdf', 'del-4');
    const booked = await call(co, 'POST', `/documents/${doc.id}/confirm`, {
      kind: 'quick',
      input: {
        kind: 'purchase',
        date: '2027-03-15',
        reference: 'P-DEL',
        partnerName: 'Papeterie du Lac',
        lines: [{ accountId: co.account('606'), ht: '100', taxCode: 'TVA19' }],
        stamp: '1',
      },
      post: true,
    });
    expect(booked.statusCode, booked.body).toBe(200);

    const res = await call(co, 'DELETE', `/documents/${doc.id}`);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('DOCUMENT_LINKED');
    expect(await rowCount('select 1 from documents where id = $1', doc.id)).toBe(1);
  });

  it('refuses once the document’s month is closed', async () => {
    const co = await ledgerCompany(app, t);
    const receipt = await uploaded(co, 'janvier.pdf', 'del-5');
    await setReading(receipt.id, '2027-01-20');
    const certificate = await uploaded(co, 'rs.pdf', 'del-6', '?kind=rs_certificate&month=2027-01');
    const open = await uploaded(co, 'fevrier.pdf', 'del-7');
    await setReading(open.id, '2027-02-03');
    await lockMonth(co, 1);

    for (const doc of [receipt, certificate]) {
      const res = await call(co, 'DELETE', `/documents/${doc.id}`);
      expect(res.statusCode).toBe(409);
      expect(res.json().code).toBe('MONTH_CLOSED');
      expect(await rowCount('select 1 from documents where id = $1', doc.id)).toBe(1);
    }
    expect((await call(co, 'DELETE', `/documents/${open.id}`)).statusCode).toBe(204);
  });

  it('never reaches another company’s document', async () => {
    const a = await ledgerCompany(app, t);
    const b = await ledgerCompany(app, t);
    const doc = await uploaded(a, 'a.pdf', 'del-8');
    expect((await call(b, 'DELETE', `/documents/${doc.id}`)).statusCode).toBe(404);
    expect(await rowCount('select 1 from documents where id = $1', doc.id)).toBe(1);
  });
});
