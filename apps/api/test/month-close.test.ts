import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DocumentView, Entry, MonthDetail, MonthList } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { CAFE_TICKET_READING, createFakeReader } from '../src/ai/fake.js';
import { auditEvents } from '../src/db/schema/index.js';
import { withTenant } from '../src/db/withTenant.js';
import { monthTaxSummary } from '../src/modules/tax/summary.js';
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
const TODAY = 'today=2027-04-05';
const detail = async (co: Co, month = '2027-03') => {
  const res = await call(co, 'GET', `/owner/months/${month}?${TODAY}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as MonthDetail;
};
const setRole = (co: Co, role: 'owner' | 'accountant') =>
  t.pool.query(`update memberships set role = $2 where user_id = $1`, [co.userId, role]);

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

let ref = 0;
async function post(co: Co, input: object) {
  const res = await call(co, 'POST', '/entries/quick', input);
  if (res.statusCode !== 201) throw new Error(res.body);
  const entry: Entry = res.json();
  expect((await call(co, 'POST', `/entries/${entry.id}/post`)).statusCode).toBe(200);
  return entry;
}
const purchase = (co: Co, date = '2027-03-08') =>
  post(co, {
    kind: 'purchase',
    date,
    reference: `A-${++ref}`,
    partnerName: 'Papeterie du Lac',
    lines: [{ accountId: co.account('606'), ht: '100', taxCode: 'TVA19' }],
    stamp: '1',
  });
const sale = async (co: Co, date = '2027-03-10', withRs = true) => {
  const client = (
    await call(co, 'POST', '/partners', { kind: 'client', name: `Client ${++ref}` })
  ).json() as { id: string };
  return post(co, {
    kind: 'sale',
    date,
    reference: `V-${++ref}`,
    partnerId: client.id,
    lines: [{ accountId: co.account('705'), ht: '1000', taxCode: 'TVA19' }],
    stamp: '1',
    ...(withRs ? { rsCode: 'RS_HON_3' } : {}),
  });
};
const statement = async (co: Co, month = '2027-03') =>
  (await upload(co, `?kind=bank_statement&month=${month}`, `st-${++ref}`)).json() as DocumentView;

describe('the month list', () => {
  it('I-815 an accountant can read the list and a month', async () => {
    const co = await ledgerCompany(app, t);
    await setRole(co, 'accountant');
    const list = await call(co, 'GET', `/owner/months?${TODAY}`);
    expect(list.statusCode, list.body).toBe(200);
    const months = (list.json() as MonthList).months.map((m) => m.month);
    expect(months).toEqual(['2027-04', '2027-03', '2027-02', '2027-01']);
    expect((await call(co, 'GET', `/owner/months/2027-03?${TODAY}`)).statusCode).toBe(200);
  });

  it('shows the due date with the 28th assumed until the filing status is known', async () => {
    const co = await ledgerCompany(app, t);
    const list = (await call(co, 'GET', `/owner/months?${TODAY}`)).json() as MonthList;
    const march = list.months.find((m) => m.month === '2027-03')!;
    // 28 April 2027 is a Wednesday.
    expect(march.deadline).toMatchObject({ dueDate: '2027-04-28', assumed: true });
    expect(list.remoteDeclaration).toBeNull();
  });
});

describe('the month detail', () => {
  it('I-808 the figures equal the tax summary', async () => {
    const co = await ledgerCompany(app, t);
    await purchase(co);
    await sale(co);
    const d = await detail(co);
    const { summary } = await withTenant(t.db, co.tenantId, (tx) => monthTaxSummary(tx, '2027-03'));
    expect(d.figures).toMatchObject({
      tvaCollected: summary.tva.collectedTotal,
      tvaDeductible: summary.tva.deductibleTotal,
      tvaDue: summary.tva.due,
      newCredit: summary.tva.newCredit,
      rsToPay: summary.withholding.withheldTotal,
      rsSuffered: summary.withholding.sufferedTotal,
      stampDuty: summary.stampDuty,
    });
    expect(d.figures.provisional).toBe(true);
    expect(d.closed).toBe(false);
  });

  it('I-809 a posted purchase without a document is listed and keeps the month open', async () => {
    const co = await ledgerCompany(app, t);
    const p = await purchase(co);
    const d = await detail(co);
    expect(d.purchasesWithoutDocument.map((m) => m.id)).toEqual([p.id]);
    expect(d.checklist.gaps).toContainEqual({ code: 'PURCHASE_WITHOUT_DOCUMENT', count: 1 });
    expect(d.checklist.ready).toBe(false);
  });

  it('compares the retenue booked on a sale with the certificates received', async () => {
    const co = await ledgerCompany(app, t);
    const s = await sale(co);
    const d = await detail(co);
    expect(d.rs.lines).toHaveLength(1);
    expect(d.rs.lines[0]).toMatchObject({ entryId: s.id, status: 'missing' });
    expect(d.checklist.gaps).toContainEqual({ code: 'CERTIFICATE_MISSING', count: 1 });
  });

  it('I-814 a foreign-currency invoice without a dinar amount blocks the month', async () => {
    const co = await ledgerCompany(app, t);
    const doc = (await upload(co, '', 'usd')).json() as DocumentView;
    await t.pool.query(
      `update documents set suggestions = suggestions
         || '{"date":{"value":"2027-03-05","text":"05/03/2027"},"currency":{"value":"USD","text":"USD"}}'::jsonb
       where id = $1`,
      [doc.id],
    );
    const d = await detail(co);
    expect(d.inbox.map((x) => x.id)).toContain(doc.id);
    expect(d.checklist.blockers.foreignWithoutDinar).toBe(1);
    expect(d.checklist.gaps.map((g) => g.code)).toContain('FOREIGN_WITHOUT_DINAR');
    const close = await call(co, 'POST', '/owner/months/2027-03/close', { acceptGaps: true });
    expect(close.statusCode).toBe(409);
    expect(close.json().code).toBe('MONTH_HAS_BLOCKERS');
  });

  it('refuses a month no fiscal year covers', async () => {
    const co = await ledgerCompany(app, t);
    expect((await call(co, 'GET', `/owner/months/2031-03?${TODAY}`)).statusCode).toBe(404);
    expect((await call(co, 'GET', `/owner/months/2027-13?${TODAY}`)).statusCode).toBe(400);
  });
});

describe('closing a month', () => {
  it('I-810 refuses to close with a draft, even when gaps are accepted', async () => {
    const co = await ledgerCompany(app, t);
    const res = await call(co, 'POST', '/entries/quick', {
      kind: 'purchase',
      date: '2027-03-08',
      reference: 'D-1',
      partnerName: 'Papeterie du Lac',
      lines: [{ accountId: co.account('606'), ht: '100', taxCode: 'TVA19' }],
      stamp: '1',
    });
    expect(res.statusCode).toBe(201);
    const close = await call(co, 'POST', '/owner/months/2027-03/close', { acceptGaps: true });
    expect(close.statusCode).toBe(409);
    expect(close.json().code).toBe('DRAFTS_IN_PERIOD');
  });

  it('I-811 lists the gaps unless they are accepted, and audits the accepted ones', async () => {
    const co = await ledgerCompany(app, t);
    await sale(co); // RS booked, no certificate, no statement
    const refused = await call(co, 'POST', '/owner/months/2027-03/close', {});
    expect(refused.statusCode).toBe(409);
    expect(refused.json().code).toBe('MONTH_NOT_COMPLETE');
    expect(refused.json().details.gaps.map((g: { code: string }) => g.code)).toEqual([
      'CERTIFICATE_MISSING',
      'STATEMENT_MISSING',
    ]);

    const closed = await call(co, 'POST', '/owner/months/2027-03/close', { acceptGaps: true });
    expect(closed.statusCode, closed.body).toBe(200);
    expect((await detail(co)).closed).toBe(true);
    const events = await t.db
      .select({ details: auditEvents.details })
      .from(auditEvents)
      .where(eq(auditEvents.action, 'month.closed'));
    const mine = events.find((e) => (e.details as { month?: string }).month === '2027-03');
    expect(mine?.details).toMatchObject({
      accepted: [
        { code: 'CERTIFICATE_MISSING', count: 1 },
        { code: 'STATEMENT_MISSING', count: 1 },
      ],
    });
  });

  it('closes a complete month without asking for anything', async () => {
    const co = await ledgerCompany(app, t);
    await statement(co);
    const d = await detail(co);
    expect(d.checklist.ready).toBe(true);
    const closed = await call(co, 'POST', '/owner/months/2027-03/close', {});
    expect(closed.statusCode, closed.body).toBe(200);
    const after = await detail(co);
    expect(after.closed).toBe(true);
    expect(after.figures.provisional).toBe(false);
  });

  it('I-812 closes in order: a later closed month blocks an earlier one', async () => {
    const co = await ledgerCompany(app, t);
    await sale(co, '2027-02-10', false);
    await sale(co, '2027-03-10', false);
    const late = await call(co, 'POST', '/owner/months/2027-03/close', { acceptGaps: true });
    // March needs February closed first (it has entries).
    expect(late.statusCode).toBe(409);
    expect(late.json().code).toBe('EARLIER_PERIOD_OPEN');
    expect(
      (await call(co, 'POST', '/owner/months/2027-02/close', { acceptGaps: true })).statusCode,
    ).toBe(200);
    expect(
      (await call(co, 'POST', '/owner/months/2027-03/close', { acceptGaps: true })).statusCode,
    ).toBe(200);
    const again = await call(co, 'POST', '/owner/months/2027-02/close', { acceptGaps: true });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('PERIOD_ALREADY_LOCKED');
  });
});

describe('the filing status', () => {
  it('I-813 the owner sets it, it is audited and moves the due date to the 20th', async () => {
    const co = await ledgerCompany(app, t);
    const res = await call(co, 'PATCH', '/owner/settings/remote-declaration', {
      remoteDeclaration: true,
    });
    expect(res.statusCode, res.body).toBe(200);
    const d = await detail(co);
    expect(d.remoteDeclaration).toBe(true);
    // 20 April 2027 is a Tuesday.
    expect(d.deadline).toMatchObject({ dueDate: '2027-04-20', assumed: false });
    const events = await t.db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.action, 'settings.remote_declaration'));
    expect(events.length).toBeGreaterThan(0);
  });

  it('I-813 an accountant cannot change it', async () => {
    const co = await ledgerCompany(app, t);
    await setRole(co, 'accountant');
    const res = await call(co, 'PATCH', '/owner/settings/remote-declaration', {
      remoteDeclaration: true,
    });
    expect(res.statusCode).toBe(403);
  });
});
