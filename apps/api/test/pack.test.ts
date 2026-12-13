import { eq } from 'drizzle-orm';
import { unzipSync, strFromU8 } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
const upload = (co: Co, filename: string, content: Buffer) => {
  const boundary = '----p' + Math.random().toString(16).slice(2);
  return app.inject({
    method: 'POST',
    url: '/documents',
    headers: { cookie: co.cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/pdf\r\n\r\n`,
      ),
      content,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
};
const pdf = (tag: string) => Buffer.from(`%PDF-1.4\n% ${tag}\n%%EOF\n`);

/** A company with one justified purchase, one without, and one inbox document. */
async function company() {
  const co = await ledgerCompany(app, t);
  const purchase = (reference: string, date: string) => ({
    kind: 'purchase',
    date,
    reference,
    partnerName: 'Papeterie du Lac',
    lines: [{ accountId: co.account('606'), ht: '100', taxCode: 'TVA19' }],
    stamp: '1',
  });
  const doc = (await upload(co, 'facture papeterie.pdf', pdf('p1'))).json();
  const booked = await call(co, 'POST', `/documents/${doc.id}/confirm`, {
    kind: 'quick',
    input: purchase('F-1', '2027-03-04'),
    post: true,
  });
  expect(booked.statusCode, booked.body).toBe(200);
  const bare = await call(co, 'POST', '/entries/quick', purchase('F-2', '2027-04-02'));
  await call(co, 'POST', `/entries/${bare.json().id}/post`);
  const inbox = (await upload(co, 'recu.pdf', pdf('p2'))).json();
  // Uploaded "today": date it inside the 2027 year the pack covers.
  await t.pool.query(`update documents set created_at = '2027-05-01' where id = $1`, [inbox.id]);
  return co;
}

const pack = (co: Co, query = '') => call(co, 'GET', `/owner/pack?year=2027${query}`);

describe('GET /owner/pack', () => {
  it('I-630 holds the documents, the reports and a read-me', async () => {
    const co = await company();
    const res = await pack(co);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-type']).toBe('application/zip');
    expect(res.headers['content-disposition']).toMatch(/attachment; filename=".+_2027\.zip"/);
    const files = unzipSync(new Uint8Array(res.rawPayload));
    const names = Object.keys(files).sort();
    expect(names).toContain('documents/2027-03-04_papeterie-du-lac_120,000.pdf');
    expect(names.some((n) => /^documents\/a-traiter\/.*recu\.pdf$/.test(n))).toBe(true);
    expect(names).toContain('balance-generale.csv');
    expect(names).toContain('journaux/AC.csv');
    expect(names.some((n) => n.startsWith('grand-livre/606'))).toBe(true);
    const readme = strFromU8(files['lisez-moi.txt']!);
    expect(readme).toContain('2027');
    expect(readme).toContain('Justificatifs manquants : 1');
    expect(readme).toContain('Papeterie du Lac');
    expect(strFromU8(files['documents/2027-03-04_papeterie-du-lac_120,000.pdf']!)).toContain('p1');
  });

  it('I-817 holds each month’s certificates and statements under justificatifs/<month>', async () => {
    const co = await company();
    const proof = async (kind: string, month: string, name: string, tag: string) => {
      const boundary = '----q' + Math.random().toString(16).slice(2);
      const res = await app.inject({
        method: 'POST',
        url: `/documents?kind=${kind}&month=${month}`,
        headers: { cookie: co.cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
        payload: Buffer.concat([
          Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/pdf\r\n\r\n`,
          ),
          pdf(tag),
          Buffer.from(`\r\n--${boundary}--\r\n`),
        ]),
      });
      expect(res.statusCode, res.body).toBe(201);
    };
    await proof('rs_certificate', '2027-03', 'certificat lac.pdf', 'cert-march');
    await proof('bank_statement', '2027-03', 'releve mars.pdf', 'stmt-march');
    const res = await pack(co);
    expect(res.statusCode, res.body).toBe(200);
    const files = unzipSync(new Uint8Array(res.rawPayload));
    const names = Object.keys(files);
    const cert = names.find((n) =>
      /^justificatifs\/2027-03\/certificat-retenue_.*certificat-lac\.pdf$/.test(n),
    );
    const stmt = names.find((n) =>
      /^justificatifs\/2027-03\/releve-bancaire_.*releve-mars\.pdf$/.test(n),
    );
    expect(cert).toBeDefined();
    expect(stmt).toBeDefined();
    expect(strFromU8(files[cert!]!)).toContain('cert-march');
    expect(strFromU8(files[stmt!]!)).toContain('stmt-march');
    // Proofs are not "à traiter".
    expect(
      names.some((n) => n.startsWith('documents/a-traiter/') && /certificat|releve/.test(n)),
    ).toBe(false);
    expect(strFromU8(files['lisez-moi.txt']!)).toContain('justificatifs/<mois>');
  });

  it('I-817 proofs count toward the size cap', async () => {
    const co = await company();
    expect((await pack(co, '&maxBytes=50')).statusCode).toBe(200);
    const boundary = '----r' + Math.random().toString(16).slice(2);
    await app.inject({
      method: 'POST',
      url: '/documents?kind=bank_statement&month=2027-03',
      headers: { cookie: co.cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="s.pdf"\r\nContent-Type: application/pdf\r\n\r\n`,
        ),
        pdf('big'),
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
    // The two documents (40 bytes) fit under 50; with the statement (21 more) they do not.
    expect((await pack(co, '&maxBytes=50')).statusCode).toBe(413);
  });

  it('I-631 keeps to the year asked for', async () => {
    const co = await company();
    const res = await call(co, 'GET', '/owner/pack?year=2026');
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe('NOT_FOUND');
  });

  it('I-632 refuses a pack above the size cap', async () => {
    const co = await company();
    const res = await pack(co, '&maxBytes=10');
    expect(res.statusCode).toBe(413);
    expect(res.json().code).toBe('PACK_TOO_LARGE');
  });

  it('I-633 is audited and private to the company', async () => {
    const co = await company();
    const other = await ledgerCompany(app, t);
    await pack(co);
    const events = await t.db
      .select({ action: auditEvents.action, details: auditEvents.details })
      .from(auditEvents)
      .where(eq(auditEvents.tenantId, co.tenantId));
    expect(events).toContainEqual({
      action: 'pack.downloaded',
      details: expect.objectContaining({ year: 2027, documents: 2 }),
    });
    const theirs = unzipSync(new Uint8Array((await pack(other)).rawPayload));
    expect(Object.keys(theirs).some((n) => n.startsWith('documents/'))).toBe(false);
  });
});
