import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { tenants } from '../src/db/schema/index.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { signup, testConfig } from './helpers.js';
import { ledgerCompany } from './ledger-fixtures.js';
import { renderPdf } from '../src/pdf/layout.js';
import { partners } from '../src/db/schema/index.js';
import type { DocumentView } from '@compta/domain';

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
const call = (co: { cookie: string }, method: string, url: string, payload?: object) =>
  app.inject({ method: method as 'GET', url, headers: { cookie: co.cookie }, payload });

describe('supplier memory and AI consent columns', () => {
  it('I-701 a partner keeps its usual TVA rate', async () => {
    const co: Co = await ledgerCompany(app, t);
    const res = await call(co, 'POST', '/partners', {
      kind: 'supplier',
      name: 'Tunisie Télécom',
      defaultTaxCode: 'TVA19',
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().defaultTaxCode).toBe('TVA19');
    const list = (await call(co, 'GET', '/partners')).json();
    expect(list[0].defaultTaxCode).toBe('TVA19');
    const bad = await call(co, 'POST', '/partners', {
      kind: 'supplier',
      name: 'Autre',
      defaultTaxCode: 'TVA15',
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe('TAX_CODE_UNKNOWN');
  });

  it('I-702 automatic reading starts off for a new company', async () => {
    const s = await signup(app);
    const [row] = await t.db
      .select({ at: tenants.aiReadingEnabledAt, by: tenants.aiReadingEnabledBy })
      .from(tenants)
      .where(eq(tenants.id, s.tenantId));
    expect(row).toEqual({ at: null, by: null });
  });
});

const upload = (co: { cookie: string }, filename: string, content: Buffer, type: string) => {
  const boundary = '----a' + Math.random().toString(16).slice(2);
  return app.inject({
    method: 'POST',
    url: '/documents',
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

/** A supplier invoice PDF with a text layer, unique by `ref`. */
const invoicePdf = (ref: string, over: { name?: string; mf?: string } = {}) =>
  renderPdf({
    defaultStyle: { font: 'Helvetica' },
    content: [
      over.name ?? 'TUNISIE TELECOM',
      `MF : ${over.mf ?? '1111111A/A/M/000'}`,
      `FACTURE N° ${ref}`,
      'Date : 14/02/2027',
      'Total HT 100,000',
      'Total TVA 19,000',
      'Total TTC 120,000',
    ],
  });

const supplier = async (co: Co, over: object = {}) => {
  const res = await call(co, 'POST', '/partners', {
    kind: 'supplier',
    name: 'Tunisie Télécom',
    matriculeFiscal: '1111111A/A/M/000',
    defaultAccountId: co.account('626'),
    defaultTaxCode: 'TVA19',
    ...over,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
};

const quick = (co: Co, doc: DocumentView, over: object = {}) => ({
  kind: 'purchase',
  date: '2027-02-14',
  reference: doc.proposal?.reference?.value ?? 'X-1',
  partnerId: doc.proposal?.partnerId ?? null,
  partnerName: doc.proposal?.partnerName?.value ?? 'Inconnu',
  lines: [{ accountId: co.account('626'), ht: '100', taxCode: 'TVA19' }],
  stamp: '1',
  totalTtc: '120',
  ...over,
});

describe('proposals and supplier memory', () => {
  it('I-703 a known supplier’s invoice comes with its category and rate', async () => {
    const co = await ledgerCompany(app, t);
    const id = await supplier(co);
    const doc = (await upload(co, 'tt.pdf', await invoicePdf('TT-1'), 'application/pdf')).json();
    expect(doc.proposal).toMatchObject({
      partnerId: id,
      categoryCode: 'TELECOM',
      reference: { value: 'TT-1' },
      taxCode: { value: 'TVA19' },
      totalTtc: { value: '120.000' },
      ready: true,
    });
    const listed = (await call(co, 'GET', '/documents')).json() as DocumentView[];
    expect(listed[0]!.proposal?.partnerId).toBe(id);
  });

  it('I-704 the name matches whatever the case and accents', async () => {
    const co = await ledgerCompany(app, t);
    const id = await supplier(co, { matriculeFiscal: null, name: 'Papeterie du Lac' });
    const doc = (
      await upload(
        co,
        'p.pdf',
        await invoicePdf('PL-9', { name: 'PAPETERIE DU LAC', mf: '7654321C/A/M/000' }),
        'application/pdf',
      )
    ).json();
    expect(doc.proposal.partnerId).toBe(id);
  });

  it('I-705 confirming a new supplier creates it and links the entry', async () => {
    const co = await ledgerCompany(app, t);
    const doc = (
      await upload(
        co,
        'n.pdf',
        await invoicePdf('NB-1', { name: 'NOUVEAU BUREAU', mf: '2222222B/A/M/000' }),
        'application/pdf',
      )
    ).json() as DocumentView;
    expect(doc.proposal?.partnerId).toBeNull();
    const res = await call(co, 'POST', `/documents/${doc.id}/confirm`, {
      kind: 'quick',
      input: quick(co, doc),
      post: true,
      remember: false,
    });
    expect(res.statusCode, res.body).toBe(200);
    const [p] = await t.db.select().from(partners).where(eq(partners.tenantId, co.tenantId));
    expect(p).toMatchObject({
      name: 'Nouveau Bureau',
      matriculeFiscal: '2222222BAM000',
      kind: 'supplier',
    });
    const entry = (await call(co, 'GET', `/entries/${res.json().entryId}`)).json();
    expect(entry.lines.some((l: { partnerId: string | null }) => l.partnerId === p!.id)).toBe(true);
  });

  it('I-706 "remember" saves the category and rate on the supplier', async () => {
    const co = await ledgerCompany(app, t);
    const doc = (
      await upload(
        co,
        'r.pdf',
        await invoicePdf('RM-1', { name: 'CAFE DES ARTS', mf: '3333333C/A/M/000' }),
        'application/pdf',
      )
    ).json() as DocumentView;
    await call(co, 'POST', `/documents/${doc.id}/confirm`, {
      kind: 'quick',
      input: quick(co, doc, {
        lines: [{ accountId: co.account('6257'), ht: '100', taxCode: 'TVA13' }],
        totalTtc: null,
      }),
      post: true,
      remember: true,
    });
    const [p] = await t.db.select().from(partners).where(eq(partners.tenantId, co.tenantId));
    expect(p).toMatchObject({ defaultAccountId: co.account('6257'), defaultTaxCode: 'TVA13' });

    const doc2 = (
      await upload(
        co,
        'r2.pdf',
        await invoicePdf('RM-2', { name: 'CAFE DES ARTS', mf: '3333333C/A/M/000' }),
        'application/pdf',
      )
    ).json() as DocumentView;
    await call(co, 'POST', `/documents/${doc2.id}/confirm`, {
      kind: 'quick',
      input: quick(co, doc2, {
        lines: [{ accountId: co.account('606'), ht: '100', taxCode: 'TVA19' }],
      }),
      post: true,
      remember: false,
    });
    const [again] = await t.db.select().from(partners).where(eq(partners.tenantId, co.tenantId));
    expect(again).toMatchObject({ defaultAccountId: co.account('6257'), defaultTaxCode: 'TVA13' });
  });

  it('I-707 the same invoice twice from a known supplier is refused', async () => {
    const co = await ledgerCompany(app, t);
    await supplier(co);
    const first = (await upload(co, 'a.pdf', await invoicePdf('DUP-1'), 'application/pdf')).json();
    const ok = await call(co, 'POST', `/documents/${first.id}/confirm`, {
      kind: 'quick',
      input: quick(co, first),
      post: true,
    });
    expect(ok.statusCode, ok.body).toBe(200);
    const pdf2 = await renderPdf({
      defaultStyle: { font: 'Helvetica' },
      content: ['TUNISIE TELECOM', 'MF : 1111111A/A/M/000', 'FACTURE N° DUP-1', 'copie'],
    });
    const second = (await upload(co, 'b.pdf', pdf2, 'application/pdf')).json();
    const dup = await call(co, 'POST', `/documents/${second.id}/confirm`, {
      kind: 'quick',
      input: quick(co, second, { reference: 'DUP-1' }),
      post: true,
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe('QUICK_DUPLICATE');
  });

  it('I-708 another company’s supplier is never matched', async () => {
    const a = await ledgerCompany(app, t);
    const b = await ledgerCompany(app, t);
    await supplier(a);
    const doc = (await upload(b, 'x.pdf', await invoicePdf('ISO-1'), 'application/pdf')).json();
    expect(doc.proposal.partnerId).toBeNull();
  });

  it('I-709 an invalid MF is not stored on a new supplier', async () => {
    const co = await ledgerCompany(app, t);
    const doc = (
      await upload(
        co,
        'y.pdf',
        await invoicePdf('Y-1', { name: 'SANS MF', mf: 'ABC' }),
        'application/pdf',
      )
    ).json() as DocumentView;
    const res = await call(co, 'POST', `/documents/${doc.id}/confirm`, {
      kind: 'quick',
      input: quick(co, doc, { partnerName: 'Sans MF' }),
      post: false,
    });
    expect(res.statusCode, res.body).toBe(200);
    const [p] = await t.db.select().from(partners).where(eq(partners.tenantId, co.tenantId));
    expect(p).toMatchObject({ name: 'Sans MF', matriculeFiscal: null });
  });
});
