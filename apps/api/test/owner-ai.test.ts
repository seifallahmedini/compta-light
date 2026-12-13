import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { auditEvents, tenants } from '../src/db/schema/index.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { signup, testConfig } from './helpers.js';
import { ledgerCompany } from './ledger-fixtures.js';
import { renderPdf } from '../src/pdf/layout.js';
import { partners } from '../src/db/schema/index.js';
import type { AiReading, DocumentView } from '@compta/domain';
import { AiTimeoutError } from '../src/ai/reader.js';
import { createAnthropicReader, readingRequest } from '../src/ai/anthropic.js';
import { CAFE_TICKET_READING, createFakeReader } from '../src/ai/fake.js';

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

describe('the Claude reader', () => {
  const answer = {
    documentType: 'receipt',
    supplierNamePrinted: {
      value: 'CAFÉ DES ARTS',
      confidence: 'high',
      sourceText: 'CAFÉ DES ARTS',
    },
    supplierNameLatin: { value: 'Café des Arts', confidence: 'high', sourceText: 'CAFÉ DES ARTS' },
    supplierMf: { value: null, confidence: 'low', sourceText: '' },
    clientName: { value: null, confidence: 'low', sourceText: '' },
    clientMf: { value: null, confidence: 'low', sourceText: '' },
    date: { value: '2026-12-04', confidence: 'high', sourceText: '04/12/2026' },
    number: { value: '004512', confidence: 'high', sourceText: 'Ticket 004512' },
    currency: { value: 'TND', confidence: 'high', sourceText: 'DT' },
    rates: [],
    totalHt: { value: null, confidence: 'low', sourceText: '' },
    totalTva: { value: null, confidence: 'low', sourceText: '' },
    stamp: { value: null, confidence: 'low', sourceText: '' },
    totalTtc: { value: '12,500', confidence: 'high', sourceText: 'TOTAL TTC 12,500' },
  };

  it('I-710 sends one image or PDF block, the output schema, and no tools', async () => {
    const sent: Record<string, unknown>[] = [];
    const fetch = (async (_url: string, init?: { body?: string }) => {
      sent.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'claude-haiku-5-5',
          content: [{ type: 'text', text: JSON.stringify(answer) }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 10 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof globalThis.fetch;
    const reader = createAnthropicReader({ apiKey: 'test-key', timeoutMs: 5000, fetch });
    const image = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const result = await reader.read({
      bytes: image,
      mime: 'image/jpeg',
      model: 'claude-haiku-5-5',
    });
    expect(result.totalTtc.value).toBe('12,500');
    const body = sent[0]! as {
      model: string;
      tools?: unknown;
      output_config: { format: { type: string } };
      messages: { content: { type: string; source?: { media_type: string; data: string } }[] }[];
    };
    expect(body.model).toBe('claude-haiku-5-5');
    expect(body.tools).toBeUndefined();
    expect(body.output_config.format.type).toBe('json_schema');
    expect(body.messages[0]!.content[0]).toMatchObject({
      type: 'image',
      source: { media_type: 'image/jpeg', data: image.toString('base64') },
    });
    const pdf = readingRequest({
      bytes: Buffer.from('%PDF-1.4'),
      mime: 'application/pdf',
      model: 'm',
    });
    expect(pdf.messages[0]!.content[0]).toMatchObject({
      type: 'document',
      source: { media_type: 'application/pdf' },
    });
  });

  it('I-711 without a key there is no reader', async () => {
    expect(app.ai).toBeNull();
  });
});

describe('automatic reading setting', () => {
  let withAi: App;
  beforeAll(async () => {
    withAi = await buildApp({
      config: testConfig(t.url),
      pool: t.pool,
      ai: createFakeReader(() => CAFE_TICKET_READING),
    });
    await withAi.ready();
  });
  afterAll(async () => {
    await withAi.close();
  });
  const on = (co: { cookie: string }, method: string, url: string, payload?: object) =>
    withAi.inject({ method: method as 'GET', url, headers: { cookie: co.cookie }, payload });

  it('I-712 says whether the feature exists', async () => {
    const co = await ledgerCompany(app, t);
    expect((await call(co, 'GET', '/owner/ai-settings')).json()).toEqual({
      available: false,
      enabled: false,
      enabledAt: null,
      enabledBy: null,
    });
    expect((await on(co, 'GET', '/owner/ai-settings')).json()).toMatchObject({
      available: true,
      enabled: false,
    });
  });

  it('I-735 says who reads the documents, for the consent screen', async () => {
    const co = await ledgerCompany(app, t);
    expect((await on(co, 'GET', '/owner/ai-settings')).json()).toMatchObject({
      provider: 'anthropic',
    });
    const azure = await buildApp({
      config: testConfig(t.url),
      pool: t.pool,
      ai: { ...createFakeReader(() => CAFE_TICKET_READING), provider: 'azure-openai' },
    });
    await azure.ready();
    const res = await azure.inject({
      method: 'GET',
      url: '/owner/ai-settings',
      headers: { cookie: co.cookie },
    });
    await azure.close();
    expect(res.json()).toMatchObject({ available: true, provider: 'azure-openai' });
  });

  it('I-713 the owner turns it on and off, both recorded', async () => {
    const co = await ledgerCompany(app, t);
    const res = await on(co, 'PUT', '/owner/ai-settings', { enabled: true });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ available: true, enabled: true });
    expect(res.json().enabledAt).toBeTruthy();
    expect(res.json().enabledBy).toBeTruthy();
    const off = await on(co, 'PUT', '/owner/ai-settings', { enabled: false });
    expect(off.json()).toMatchObject({ enabled: false, enabledAt: null });
    const events = await t.db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.tenantId, co.tenantId));
    expect(events.map((e) => e.action)).toEqual(
      expect.arrayContaining(['ai.reading_enabled', 'ai.reading_disabled']),
    );
  });

  it('I-714 an accountant cannot change it', async () => {
    const co = await ledgerCompany(app, t);
    await t.pool.query(`update memberships set role = 'accountant' where user_id = $1`, [
      co.userId,
    ]);
    expect((await on(co, 'PUT', '/owner/ai-settings', { enabled: true })).statusCode).toBe(403);
    expect((await on(co, 'GET', '/owner/ai-settings')).statusCode).toBe(200);
  });

  it('I-715 cannot be turned on without a key', async () => {
    const co = await ledgerCompany(app, t);
    const res = await call(co, 'PUT', '/owner/ai-settings', { enabled: true });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('AI_UNAVAILABLE');
  });
});

describe('POST /documents/:id/read', () => {
  let reading: App;
  let answer: (input: { model: string }) => AiReading | Promise<AiReading>;
  let fake: ReturnType<typeof createFakeReader>;
  beforeAll(async () => {
    fake = createFakeReader((input) => answer(input));
    reading = await buildApp({ config: testConfig(t.url), pool: t.pool, ai: fake });
    await reading.ready();
  });
  afterAll(async () => {
    await reading.close();
  });
  const on = (co: { cookie: string }, method: string, url: string, payload?: object) =>
    reading.inject({ method: method as 'GET', url, headers: { cookie: co.cookie }, payload });
  const photo = (tag: string) =>
    Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`photo ${tag}`)]);
  const enabledCompany = async () => {
    const co = await ledgerCompany(app, t);
    expect((await on(co, 'PUT', '/owner/ai-settings', { enabled: true })).statusCode).toBe(200);
    return co;
  };
  const uploadPhoto = async (co: Co, tag: string) =>
    (await upload(co, `${tag}.jpg`, photo(tag), 'image/jpeg')).json() as DocumentView;
  const readIt = (co: Co, id: string) => on(co, 'POST', `/documents/${id}/read`);
  const events = async (co: Co) =>
    t.db
      .select({ action: auditEvents.action, details: auditEvents.details })
      .from(auditEvents)
      .where(eq(auditEvents.tenantId, co.tenantId));

  it('I-716 merges the reading into the suggestions, and records it', async () => {
    answer = () => CAFE_TICKET_READING;
    const co = await enabledCompany();
    const doc = await uploadPhoto(co, 'r1');
    const res = await readIt(co, doc.id);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.reading).toEqual({ outcome: 'ok', model: 'claude-haiku-5-5', retried: false });
    expect(body.document.suggestions).toMatchObject({
      partnerName: { value: 'Café des Arts', source: 'ai' },
      reference: { value: '004512' },
      totalTtc: { value: '12.500', confidence: 'high', source: 'ai' },
      date: { value: '2026-12-04' },
      ai: { model: 'claude-haiku-5-5', outcome: 'ok', retried: false },
    });
    expect(body.document.proposal).toMatchObject({ totalTtc: { value: '12.500' } });
    expect(fake.calls.at(-1)).toMatchObject({ mime: 'image/jpeg', model: 'claude-haiku-5-5' });
    expect(await events(co)).toContainEqual({
      action: 'document.ai_read',
      details: { model: 'claude-haiku-5-5', outcome: 'ok', retried: false },
    });
  });

  it('I-736 our own invoice to a foreign client becomes a sale proposal, without a dinar total', async () => {
    const ownMf = `${String(Date.now()).slice(-7)}B/A/M/000`;
    const co = await ledgerCompany(app, t, { matriculeFiscal: ownMf });
    expect((await on(co, 'PUT', '/owner/ai-settings', { enabled: true })).statusCode).toBe(200);
    const company = { mf: ownMf };
    const f = (value: string | null) => ({
      value,
      confidence: 'high' as const,
      sourceText: value ?? '',
    });
    answer = () => ({
      ...CAFE_TICKET_READING,
      documentType: 'invoice',
      supplierNamePrinted: f('NOTRE SOCIÉTÉ'),
      supplierNameLatin: f('NOTRE SOCIÉTÉ'),
      supplierMf: f(company.mf),
      clientName: f('Globex Corporation'),
      clientMf: { value: null, confidence: 'low', sourceText: '' },
      number: f('2026-11'),
      currency: f('USD'),
      rates: [{ ratePercent: '0', base: '4670.00', tva: '0.00' }],
      totalHt: f('4670.00'),
      totalTva: f('0.00'),
      stamp: f('0'),
      totalTtc: f('4,670.000'),
    });
    const doc = await uploadPhoto(co, 'own-invoice');
    const res = await readIt(co, doc.id);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.reading.outcome).toBe('ok');
    expect(fake.calls.at(-1)?.model).toBe('claude-haiku-5-5');
    expect(body.document.suggestions).toMatchObject({
      direction: { value: 'sale' },
      currency: { value: 'USD' },
      totalTtc: { value: '4670.000' },
    });
    expect(body.document.proposal).toMatchObject({
      kind: 'sale',
      partnerName: { value: 'Globex Corporation' },
      totalTtc: null,
      currency: 'USD',
      ready: false,
    });
  });

  it('I-717 refuses when the company has not turned it on', async () => {
    answer = () => CAFE_TICKET_READING;
    const co = await ledgerCompany(app, t);
    const doc = await uploadPhoto(co, 'r2');
    const before = fake.calls.length;
    const res = await readIt(co, doc.id);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('AI_DISABLED');
    expect(fake.calls.length).toBe(before);
  });

  it('I-718 only inbox receipts of the company', async () => {
    answer = () => CAFE_TICKET_READING;
    const co = await enabledCompany();
    const other = await enabledCompany();
    const doc = await uploadPhoto(co, 'r3');
    expect((await readIt(other, doc.id)).statusCode).toBe(404);
    await on(co, 'POST', `/documents/${doc.id}/discard`);
    const res = await readIt(co, doc.id);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('DOCUMENT_NOT_READABLE');
  });

  it('I-719 failed checks get a second reading with the larger model', async () => {
    answer = ({ model }) =>
      model === 'claude-haiku-5-5'
        ? { ...CAFE_TICKET_READING, totalTtc: { value: null, confidence: 'low', sourceText: '' } }
        : CAFE_TICKET_READING;
    const co = await enabledCompany();
    const doc = await uploadPhoto(co, 'r4');
    const body = (await readIt(co, doc.id)).json();
    expect(body.reading).toEqual({ outcome: 'ok', model: 'claude-sonnet-5-5', retried: true });
    expect(body.document.suggestions.totalTtc.value).toBe('12.500');
  });

  it('I-720 still failing: values are kept but marked unsure', async () => {
    answer = () => ({
      ...CAFE_TICKET_READING,
      totalHt: { value: '100', confidence: 'high', sourceText: '' },
      totalTva: { value: '19', confidence: 'high', sourceText: '' },
      totalTtc: { value: '150', confidence: 'high', sourceText: '' },
    });
    const co = await enabledCompany();
    const doc = await uploadPhoto(co, 'r5');
    const body = (await readIt(co, doc.id)).json();
    expect(body.reading.outcome).toBe('checks_failed');
    expect(body.document.suggestions.totalTtc.confidence).toBe('low');
    expect(body.document.proposal.unsure).toContain('totalTtc');
  });

  it('I-721 an error or a timeout leaves the document as it was', async () => {
    const co = await enabledCompany();
    answer = () => {
      throw new Error('boom');
    };
    const doc = await uploadPhoto(co, 'r6');
    const res = await readIt(co, doc.id);
    expect(res.statusCode).toBe(200);
    expect(res.json().reading.outcome).toBe('error');
    expect(res.json().document.suggestions.totalTtc).toBeUndefined();
    answer = () => {
      throw new AiTimeoutError();
    };
    const again = (await readIt(co, doc.id)).json();
    expect(again.reading.outcome).toBe('timeout');
    expect((await events(co)).filter((e) => e.action === 'document.ai_read')).toHaveLength(2);
  });

  it('I-722 a matricule read exactly in the PDF text is kept', async () => {
    answer = () => ({
      ...CAFE_TICKET_READING,
      supplierMf: { value: '9999999B/A/M/000', confidence: 'high', sourceText: '' },
    });
    const co = await enabledCompany();
    const doc = (await upload(co, 'tt.pdf', await invoicePdf('TX-1'), 'application/pdf')).json();
    const body = (await readIt(co, doc.id)).json();
    expect(body.document.suggestions.partnerMf).toMatchObject({
      value: '1111111AAM000',
      source: 'text',
    });
  });

  it('I-723 no database transaction is open while the model reads', async () => {
    let open = -1;
    answer = async () => {
      const r = await t.pool.query(
        `select count(*)::int as n from pg_stat_activity
         where datname = current_database() and state like 'idle in transaction%'`,
      );
      open = r.rows[0].n;
      return CAFE_TICKET_READING;
    };
    const co = await enabledCompany();
    const doc = await uploadPhoto(co, 'r7');
    expect((await readIt(co, doc.id)).statusCode).toBe(200);
    expect(open).toBe(0);
  });

  it('I-724 is limited to 60 readings per company every 10 minutes', async () => {
    answer = () => CAFE_TICKET_READING;
    const co = await enabledCompany();
    const doc = await uploadPhoto(co, 'r8');
    for (let i = 0; i < 60; i++) {
      expect((await readIt(co, doc.id)).statusCode).toBe(200);
    }
    expect((await readIt(co, doc.id)).statusCode).toBe(429);
  });
});
