import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DocumentView, RsCertificateReading } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import {
  CAFE_TICKET_READING,
  SYNTHETIC_CERTIFICATE_READING,
  createFakeReader,
} from '../src/ai/fake.js';
import { AiTimeoutError } from '../src/ai/reader.js';
import { auditEvents } from '../src/db/schema/index.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { testConfig } from './helpers.js';
import { ledgerCompany } from './ledger-fixtures.js';

let t: TestDatabase;
let app: App;
let answer: (model: string) => RsCertificateReading | Promise<RsCertificateReading>;
let fake: ReturnType<typeof createFakeReader>;
beforeAll(async () => {
  t = await createTestDatabase();
  fake = createFakeReader(
    () => CAFE_TICKET_READING,
    (input) => answer(input.model),
  );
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
const upload = (co: { cookie: string }, query: string, tag: string) => {
  const boundary = '----c' + Math.random().toString(16).slice(2);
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
const certificate = async (co: Co, tag: string) =>
  (await upload(co, '?kind=rs_certificate&month=2027-03', tag)).json() as DocumentView;
const enabled = async () => {
  const co = await ledgerCompany(app, t);
  expect((await call(co, 'PUT', '/owner/ai-settings', { enabled: true })).statusCode).toBe(200);
  return co;
};
const events = (co: Co) =>
  t.db
    .select({ action: auditEvents.action, details: auditEvents.details })
    .from(auditEvents)
    .where(eq(auditEvents.tenantId, co.tenantId));

describe('reading an RS certificate', () => {
  it('I-803 reads nothing without the company’s consent', async () => {
    answer = () => SYNTHETIC_CERTIFICATE_READING;
    const co = await ledgerCompany(app, t);
    const doc = await certificate(co, 'off');
    const before = fake.certificateCalls.length;
    const res = await call(co, 'POST', `/documents/${doc.id}/read`);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('AI_DISABLED');
    expect(fake.certificateCalls.length).toBe(before);
  });

  it('I-803 with consent the reading is checked and stored on the document', async () => {
    answer = () => SYNTHETIC_CERTIFICATE_READING;
    const co = await enabled();
    const doc = await certificate(co, 'on');
    const res = await call(co, 'POST', `/documents/${doc.id}/read`);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.reading).toEqual({ outcome: 'ok', model: 'claude-haiku-5-5', retried: false });
    expect(body.document.suggestions.certificate).toMatchObject({
      payerName: { value: 'Société Lac Informatique', source: 'ai' },
      base: { value: '1000.000' },
      rateBp: { value: '150' },
      amount: { value: '15.000', confidence: 'high' },
    });
    expect(body.document.suggestions.ai).toMatchObject({ outcome: 'ok', retried: false });
    expect(body.document.month).toBe('2027-03');
    expect(fake.certificateCalls.at(-1)).toMatchObject({ mime: 'application/pdf' });
    expect(await events(co)).toContainEqual({
      action: 'document.ai_read',
      details: { model: 'claude-haiku-5-5', outcome: 'ok', retried: false },
    });
  });

  it('a failed check gets one more reading with the larger model', async () => {
    const wrong: RsCertificateReading = {
      ...SYNTHETIC_CERTIFICATE_READING,
      amount: { value: '20,000', confidence: 'high', sourceText: '20,000' },
    };
    answer = (model) => (model === 'claude-haiku-5-5' ? wrong : SYNTHETIC_CERTIFICATE_READING);
    const co = await enabled();
    const doc = await certificate(co, 'retry');
    const res = await call(co, 'POST', `/documents/${doc.id}/read`);
    expect(res.json().reading).toEqual({
      outcome: 'ok',
      model: 'claude-sonnet-5-5',
      retried: true,
    });
    expect(res.json().document.suggestions.certificate.amount.value).toBe('15.000');
  });

  it('a reading that still fails its checks is kept, marked, and never corrected', async () => {
    answer = () => ({
      ...SYNTHETIC_CERTIFICATE_READING,
      amount: { value: '20,000', confidence: 'high', sourceText: '20,000' },
    });
    const co = await enabled();
    const doc = await certificate(co, 'bad');
    const res = await call(co, 'POST', `/documents/${doc.id}/read`);
    expect(res.json().reading.outcome).toBe('checks_failed');
    expect(res.json().document.suggestions.certificate).toMatchObject({
      amount: { value: '20.000', confidence: 'low' },
      notes: ['AMOUNT_MISMATCH'],
    });
  });

  it('a timeout leaves the document as it was', async () => {
    answer = () => {
      throw new AiTimeoutError();
    };
    const co = await enabled();
    const doc = await certificate(co, 'slow');
    const res = await call(co, 'POST', `/documents/${doc.id}/read`);
    expect(res.statusCode).toBe(200);
    expect(res.json().reading.outcome).toBe('timeout');
    expect(res.json().document.suggestions.certificate).toBeUndefined();
  });

  it('a bank statement is never read, even with consent', async () => {
    answer = () => SYNTHETIC_CERTIFICATE_READING;
    const co = await enabled();
    const statement = (
      await upload(co, '?kind=bank_statement&month=2027-03', 'rel')
    ).json() as DocumentView;
    const calls = fake.calls.length + fake.certificateCalls.length;
    const res = await call(co, 'POST', `/documents/${statement.id}/read`);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('DOCUMENT_NOT_READABLE');
    expect(fake.calls.length + fake.certificateCalls.length).toBe(calls);
  });
});
