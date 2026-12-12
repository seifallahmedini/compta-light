import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DocumentView } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { auditEvents } from '../src/db/schema/index.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { testConfig } from './helpers.js';
import { ledgerCompany } from './ledger-fixtures.js';
import { renderPdf } from '../src/pdf/layout.js';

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
export const call = (co: Co, method: string, url: string, payload?: object) =>
  app.inject({ method: method as 'GET', url, headers: { cookie: co.cookie }, payload });

export const upload = (co: Co, filename: string, content: Buffer, type: string) => {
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
    url: '/documents',
    headers: { cookie: co.cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload,
  });
};

/** A tiny valid-looking PDF without a text layer, made unique by `tag`. */
export const pdf = (tag: string) =>
  Buffer.from(`%PDF-1.4\n% ${tag}\n1 0 obj << /Type /Catalog >> endobj\ntrailer << >>\n%%EOF\n`);
/** JPEG magic bytes followed by filler, made unique by `tag`. */
export const jpeg = (tag: string) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`JFIF ${tag}`)]);

const list = async (co: Co, status = 'inbox') =>
  (await call(co, 'GET', `/documents?status=${status}`)).json() as DocumentView[];

describe('documents: upload, list, download, discard', () => {
  it('I-610 a PDF lands in the inbox and is audited', async () => {
    const co = await ledgerCompany(app, t);
    const res = await upload(co, 'facture steg.pdf', pdf('a'), 'application/pdf');
    expect(res.statusCode, res.body).toBe(201);
    const doc = res.json() as DocumentView;
    expect(doc).toMatchObject({
      kind: 'receipt',
      status: 'inbox',
      originalName: 'facture steg.pdf',
      mime: 'application/pdf',
      size: pdf('a').length,
      entryId: null,
      bankLineId: null,
    });
    expect(await list(co)).toHaveLength(1);
    const events = await t.db
      .select({ action: auditEvents.action, targetId: auditEvents.targetId })
      .from(auditEvents)
      .where(eq(auditEvents.tenantId, co.tenantId));
    expect(events).toContainEqual({ action: 'document.uploaded', targetId: doc.id });
  });

  it('I-611 a phone photo is accepted, without suggestions', async () => {
    const co = await ledgerCompany(app, t);
    const res = await upload(co, 'IMG_0042.jpg', jpeg('b'), 'image/jpeg');
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ mime: 'image/jpeg', suggestions: {} });
  });

  it('I-612 the type is read from the content, not the name', async () => {
    const co = await ledgerCompany(app, t);
    const exe = Buffer.from('MZ\x90\x00 not a pdf');
    const res = await upload(co, 'facture.pdf', exe, 'application/pdf');
    expect(res.statusCode).toBe(415);
    expect(res.json().code).toBe('UNSUPPORTED_MEDIA');
  });

  it('I-613 refuses files above 10 MB', async () => {
    const co = await ledgerCompany(app, t);
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(10 * 1024 * 1024)]);
    const res = await upload(co, 'big.pdf', big, 'application/pdf');
    expect(res.statusCode).toBe(413);
  });

  it('I-614 the same file twice is a duplicate', async () => {
    const co = await ledgerCompany(app, t);
    const first = (await upload(co, 'a.pdf', pdf('dup'), 'application/pdf')).json();
    const again = await upload(co, 'copie.pdf', pdf('dup'), 'application/pdf');
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'DOCUMENT_DUPLICATE', details: { id: first.id } });
  });

  it('I-615 another company sees nothing', async () => {
    const a = await ledgerCompany(app, t);
    const b = await ledgerCompany(app, t);
    const doc = (await upload(a, 'a.pdf', pdf('iso'), 'application/pdf')).json();
    expect(await list(b, 'all')).toEqual([]);
    expect((await call(b, 'GET', `/documents/${doc.id}/file`)).statusCode).toBe(404);
    expect((await call(b, 'POST', `/documents/${doc.id}/discard`)).statusCode).toBe(404);
    // The same file is not a duplicate for another company.
    expect((await upload(b, 'a.pdf', pdf('iso'), 'application/pdf')).statusCode).toBe(201);
  });

  it('I-616 downloads the file as received', async () => {
    const co = await ledgerCompany(app, t);
    const doc = (await upload(co, 'reçu "café".jpg', jpeg('dl'), 'image/jpeg')).json();
    const res = await call(co, 'GET', `/documents/${doc.id}/file`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['content-disposition']).toMatch(/^inline; filename="[\w.\- ]+"$/);
    expect(res.rawPayload.equals(jpeg('dl'))).toBe(true);
  });

  it('I-617 discard hides a document, restore brings it back', async () => {
    const co = await ledgerCompany(app, t);
    const doc = (await upload(co, 'x.pdf', pdf('disc'), 'application/pdf')).json();
    const res = await call(co, 'POST', `/documents/${doc.id}/discard`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe('discarded');
    expect(await list(co)).toEqual([]);
    expect((await list(co, 'discarded')).map((d) => d.id)).toEqual([doc.id]);
    const back = await call(co, 'POST', `/documents/${doc.id}/restore`);
    expect(back.json().status).toBe('inbox');
  });
});

describe('documents: suggestions', () => {
  it('I-618 reads suggestions from a PDF with text', async () => {
    const co = await ledgerCompany(app, t);
    const file = await renderPdf({
      content: [
        'Papeterie du Lac',
        'MF : 7654321C/A/M/000',
        'Date : 14/02/2027',
        'Total HT 100,000',
        'Total TVA 19,000',
        'Total TTC 120,000',
      ],
      defaultStyle: { font: 'Helvetica' },
    });
    const res = await upload(co, 'papeterie.pdf', file, 'application/pdf');
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().suggestions).toMatchObject({
      date: { value: '2027-02-14' },
      partnerMf: { value: '7654321CAM000' },
      totalHt: { value: '100.000' },
      tva: { value: '19.000' },
      totalTtc: { value: '120.000' },
      notes: ['TOTALS_WITH_STAMP'],
    });
  });
});

export const teifFile = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../packages/domain/test/fixtures/teif/${name}`, import.meta.url)),
  );
/** In v187-comma.xml the seller is 0987654BAP000. */
export const SELLER_MF = '0987654B/A/P/000';

describe('documents: El Fatoora files', () => {
  it('I-620 an invoice we issued becomes a sales document with its import', async () => {
    const co = await ledgerCompany(app, t, { matriculeFiscal: SELLER_MF });
    const res = await upload(co, 'FV-187.xml', teifFile('v187-comma.xml'), 'text/xml');
    expect(res.statusCode, res.body).toBe(201);
    const doc = res.json() as DocumentView;
    expect(doc).toMatchObject({ kind: 'teif_sale', mime: 'application/xml', status: 'inbox' });
    expect(doc.importId).toBeTruthy();
    const preview = await call(co, 'GET', `/documents/${doc.id}/teif`);
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json()).toMatchObject({
      direction: 'sale',
      importId: doc.importId,
      input: { kind: 'sale', totalTtc: '1191.000' },
      review: expect.arrayContaining(['CLIENT_NEW']),
    });
  });

  it('a supplier invoice becomes a purchase document', async () => {
    const co = await ledgerCompany(app, t, { matriculeFiscal: '7654321C/A/M/000' });
    const res = await upload(co, 'FA.xml', teifFile('v188-simple.xml'), 'application/xml');
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().kind).toBe('teif_purchase');
  });

  it('I-621 the same sales file twice is a duplicate', async () => {
    const co = await ledgerCompany(app, t, { matriculeFiscal: SELLER_MF });
    await upload(co, 'a.xml', teifFile('v187-comma.xml'), 'text/xml');
    const again = await upload(co, 'b.xml', teifFile('v187-comma.xml'), 'text/xml');
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('DOCUMENT_DUPLICATE');
  });

  it('an XML file that is not El Fatoora is refused with the reason', async () => {
    const co = await ledgerCompany(app, t);
    const res = await upload(co, 'x.xml', Buffer.from('<?xml version="1.0"?><a/>'), 'text/xml');
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toMatch(/^TEIF_/);
  });
});
