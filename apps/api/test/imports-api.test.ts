import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Entry, Partner } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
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

const fixture = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../packages/domain/test/fixtures/teif/${name}`, import.meta.url)),
  );
type Co = Awaited<ReturnType<typeof ledgerCompany>>;
const company = () => ledgerCompany(app, t, { matriculeFiscal: '7654321C/A/M/000' });

function multipart(filename: string, content: Buffer, type = 'text/xml') {
  const boundary = '----compta' + Math.random().toString(16).slice(2);
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
    ),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}
const upload = (co: Co, filename: string, content: Buffer, type?: string) => {
  const m = multipart(filename, content, type);
  return app.inject({
    method: 'POST',
    url: '/imports/teif',
    headers: { cookie: co.cookie, 'content-type': m.contentType },
    payload: m.body,
  });
};
const call = (co: Co, method: string, url: string, payload?: object) =>
  app.inject({ method: method as 'GET', url, headers: { cookie: co.cookie }, payload });

describe('imports API', () => {
  it('I-025-01 upload → preview → confirm creates the draft; nothing exists before confirming', async () => {
    const co = await company();
    const res = await upload(co, 'facture-garage.xml', fixture('v188-simple.xml'));
    expect(res.statusCode, res.body).toBe(201);
    const preview = res.json();
    expect(preview).toMatchObject({
      fileName: 'facture-garage.xml',
      supplier: {
        id: null,
        name: 'GARAGE AUTO LAC SARL',
        matriculeFiscal: '1234567RAM000',
        hasDefaultAccount: false,
      },
      invoice: { number: 'FA-2026-0417', totalTtc: '72950.000' },
      review: ['DEFAULT_ACCOUNT', 'SUPPLIER_NEW'],
    });
    expect(preview.input.lines).toHaveLength(2);
    expect((await call(co, 'GET', '/partners')).json()).toEqual([]);
    expect((await call(co, 'GET', '/entries')).json()).toEqual([]);

    // Uploading the same pending file again gives the same preview.
    expect((await upload(co, 'copie.xml', fixture('v188-simple.xml'))).json().importId).toBe(
      preview.importId,
    );

    const done = await call(co, 'POST', `/imports/${preview.importId}/confirm`, {
      accountId: co.account('615'),
      rememberAccount: true,
    });
    expect(done.statusCode, done.body).toBe(201);
    const entry: Entry = (await call(co, 'GET', `/entries/${done.json().entryId}`)).json();
    expect(entry).toMatchObject({
      status: 'draft',
      journal: { code: 'AC' },
      totalDebit: '72950.000',
    });
    expect(entry.lines.filter((l) => l.accountCode === '615')).toHaveLength(2);

    // I-025-04 the unknown supplier now exists, with the remembered account.
    const [supplier]: Partner[] = (await call(co, 'GET', '/partners')).json();
    expect(supplier).toMatchObject({
      name: 'GARAGE AUTO LAC SARL',
      matriculeFiscal: '1234567RAM000',
      kind: 'supplier',
      defaultAccountId: co.account('615'),
    });

    const again = await call(co, 'POST', `/imports/${preview.importId}/confirm`, {});
    expect(again.json().code).toBe('IMPORT_DONE');
    const list = (await call(co, 'GET', '/imports')).json();
    expect(list[0]).toMatchObject({
      documentNumber: 'FA-2026-0417',
      partnerName: 'GARAGE AUTO LAC SARL',
      entryStatus: 'draft',
    });
  });

  it('confirm can post straight away', async () => {
    const co = await company();
    const preview = (await upload(co, 'a.xml', fixture('v188-multirate.xml'))).json();
    const done = await call(co, 'POST', `/imports/${preview.importId}/confirm`, { post: true });
    const entry: Entry = (await call(co, 'GET', `/entries/${done.json().entryId}`)).json();
    expect(entry).toMatchObject({
      status: 'posted',
      number: 'AC-2027-0001',
      totalDebit: '12406.500',
    });
  });

  it('review fix: confirming twice at once creates one purchase entry', async () => {
    const co = await company();
    const preview = (await upload(co, 'f.xml', fixture('v188-simple.xml'))).json();
    const body = { accountId: co.account('615'), post: true };
    const [a, b] = await Promise.all([
      call(co, 'POST', `/imports/${preview.importId}/confirm`, body),
      call(co, 'POST', `/imports/${preview.importId}/confirm`, body),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
    expect((await call(co, 'GET', '/entries')).json()).toHaveLength(1);
  });

  it('I-025-02 a file over 2 MB is refused with 413', async () => {
    const co = await company();
    const big = Buffer.concat([fixture('v188-simple.xml'), Buffer.alloc(2 * 1024 * 1024, 0x20)]);
    const res = await upload(co, 'big.xml', big);
    expect(res.statusCode).toBe(413);
    expect(res.json().code).toBe('FILE_TOO_LARGE');
  });

  it('I-025-03 a file that is not XML is refused with 415', async () => {
    const co = await company();
    expect(
      (await upload(co, 'facture.pdf', Buffer.from('%PDF-1.4'), 'application/pdf')).statusCode,
    ).toBe(415);
    expect((await upload(co, 'facture.xml', Buffer.from('x'), 'image/png')).statusCode).toBe(415);
    expect((await call(co, 'POST', '/imports/teif', { file: 'x' })).statusCode).toBe(415);
  });

  it('a broken or foreign invoice is explained and not stored', async () => {
    const co = await ledgerCompany(app, t, { matriculeFiscal: '1111111A/A/M/000' });
    const res = await upload(co, 'f.xml', fixture('v188-simple.xml'));
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'TEIF_WRONG_BUYER' });
    expect((await call(co, 'GET', '/imports')).json()).toEqual([]);
  });

  it('discards a pending upload, the original file can be downloaded, and other companies see nothing', async () => {
    const co = await company();
    const other = await company();
    const preview = (await upload(co, 'facture garage.xml', fixture('v188-simple.xml'))).json();
    const file = await call(co, 'GET', `/imports/${preview.importId}/file`);
    expect(file.headers['content-disposition']).toBe('attachment; filename="facture garage.xml"');
    expect(file.rawPayload.equals(fixture('v188-simple.xml'))).toBe(true);
    expect((await call(other, 'GET', `/imports/${preview.importId}/file`)).statusCode).toBe(404);
    expect((await call(other, 'POST', `/imports/${preview.importId}/confirm`, {})).statusCode).toBe(
      404,
    );
    expect((await call(co, 'DELETE', `/imports/${preview.importId}`)).statusCode).toBe(204);
    expect((await call(co, 'GET', '/imports')).json()).toEqual([]);
  });
});
