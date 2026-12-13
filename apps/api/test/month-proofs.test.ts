import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DocumentView } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { CAFE_TICKET_READING, createFakeReader } from '../src/ai/fake.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { testConfig } from './helpers.js';
import { ledgerCompany } from './ledger-fixtures.js';

let t: TestDatabase;
let app: App;
let fake: ReturnType<typeof createFakeReader>;
beforeAll(async () => {
  t = await createTestDatabase();
  fake = createFakeReader(() => CAFE_TICKET_READING);
  app = await buildApp({ config: testConfig(t.url), pool: t.pool, ai: fake });
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await t.close();
});

type Co = Awaited<ReturnType<typeof ledgerCompany>>;
const call = (co: { cookie: string }, method: string, url: string, payload?: object) =>
  app.inject({ method: method as 'GET', url, headers: { cookie: co.cookie }, payload });

const upload = (
  co: { cookie: string },
  query: string,
  filename: string,
  content: Buffer,
  type: string,
) => {
  const boundary = '----m' + Math.random().toString(16).slice(2);
  return app.inject({
    method: 'POST',
    url: `/documents${query}`,
    headers: { cookie: co.cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
      ),
      content,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
};
/** Synthetic files only: made-up bytes, unique by `tag`. */
const pdf = (tag: string) => Buffer.from(`%PDF-1.4\n% synthetic ${tag}\n%%EOF\n`);
const jpeg = (tag: string) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`synthetic ${tag}`)]);

const STATEMENT = '?kind=bank_statement&month=2027-03';
const CERTIFICATE = '?kind=rs_certificate&month=2027-03';

describe('uploading the month proofs', () => {
  it('I-802 a statement is stored for its month and never read, even with consent', async () => {
    const co: Co = await ledgerCompany(app, t);
    expect((await call(co, 'PUT', '/owner/ai-settings', { enabled: true })).statusCode).toBe(200);
    const before = fake.calls.length;
    const res = await upload(co, STATEMENT, 'releve-mars.pdf', pdf('s1'), 'application/pdf');
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      kind: 'bank_statement',
      month: '2027-03',
      status: 'inbox',
      suggestions: {},
    });
    const photo = await upload(co, STATEMENT, 'releve.jpg', jpeg('s2'), 'image/jpeg');
    expect(photo.statusCode).toBe(201);
    expect(fake.calls.length).toBe(before);
  });

  it('a statement needs a month, inside the company’s fiscal years', async () => {
    const co = await ledgerCompany(app, t);
    const none = await upload(co, '?kind=bank_statement', 'r.pdf', pdf('s3'), 'application/pdf');
    expect(none.statusCode).toBe(400);
    expect(none.json().code).toBe('MONTH_REQUIRED');
    const bad = await upload(
      co,
      '?kind=bank_statement&month=2027-13',
      'r.pdf',
      pdf('s4'),
      'application/pdf',
    );
    expect(bad.statusCode).toBe(400);
    const outside = await upload(
      co,
      '?kind=bank_statement&month=2030-01',
      'r.pdf',
      pdf('s5'),
      'application/pdf',
    );
    expect(outside.statusCode).toBe(409);
    expect(outside.json().code).toBe('MONTH_NOT_OPEN');
  });

  it('only PDF and photos are accepted for a statement or a certificate', async () => {
    const co = await ledgerCompany(app, t);
    const xml = Buffer.from('<?xml version="1.0"?><x/>');
    expect((await upload(co, STATEMENT, 'r.xml', xml, 'application/xml')).statusCode).toBe(415);
    expect((await upload(co, CERTIFICATE, 'c.xml', xml, 'application/xml')).statusCode).toBe(415);
  });

  it('a certificate is stored for its month without reading yet', async () => {
    const co = await ledgerCompany(app, t);
    const res = await upload(co, CERTIFICATE, 'certificat-rs.pdf', pdf('c1'), 'application/pdf');
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ kind: 'rs_certificate', month: '2027-03', suggestions: {} });
  });

  it('I-804 the same file twice is refused', async () => {
    const co = await ledgerCompany(app, t);
    expect((await upload(co, STATEMENT, 'r.pdf', pdf('d1'), 'application/pdf')).statusCode).toBe(
      201,
    );
    const again = await upload(co, STATEMENT, 'r-copie.pdf', pdf('d1'), 'application/pdf');
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('DOCUMENT_DUPLICATE');
  });

  it('I-805 proofs stay out of the inbox and are listed by month', async () => {
    const co = await ledgerCompany(app, t);
    const receipt = (
      await upload(co, '', 'ticket.jpg', jpeg('r1'), 'image/jpeg')
    ).json() as DocumentView;
    await upload(co, CERTIFICATE, 'c.pdf', pdf('c2'), 'application/pdf');
    await upload(co, STATEMENT, 's.pdf', pdf('s6'), 'application/pdf');
    await upload(co, '?kind=bank_statement&month=2027-04', 's4.pdf', pdf('s7'), 'application/pdf');

    for (const status of ['inbox', 'all']) {
      const list = (await call(co, 'GET', `/documents?status=${status}`)).json() as DocumentView[];
      expect(list.map((d) => d.id)).toEqual([receipt.id]);
    }
    const march = (
      await call(co, 'GET', '/documents/proofs?month=2027-03')
    ).json() as DocumentView[];
    expect(march.map((d) => d.kind).sort()).toEqual(['bank_statement', 'rs_certificate']);
    const april = (
      await call(co, 'GET', '/documents/proofs?month=2027-04')
    ).json() as DocumentView[];
    expect(april.map((d) => d.kind)).toEqual(['bank_statement']);
  });

  it('a proof of another company is never listed', async () => {
    const a = await ledgerCompany(app, t);
    const b = await ledgerCompany(app, t);
    await upload(a, STATEMENT, 's.pdf', pdf('x1'), 'application/pdf');
    const seen = (await call(b, 'GET', '/documents/proofs?month=2027-03')).json() as DocumentView[];
    expect(seen).toEqual([]);
  });
});
