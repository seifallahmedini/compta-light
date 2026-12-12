import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { auditEvents, systemAccounts, fiscalYears } from '../src/db/schema/index.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { testConfig } from './helpers.js';
import type { YearEndForecastView } from '@compta/domain';
import { ledgerCompany } from './ledger-fixtures.js';
import { signup } from './helpers.js';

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

const yearId = async (co: Co) =>
  (
    await t.db
      .select({ id: fiscalYears.id })
      .from(fiscalYears)
      .where(eq(fiscalYears.tenantId, co.tenantId))
  )[0]!.id;

describe('IS instalments account and last year’s IS', () => {
  it('I-601 every company maps IS_INSTALMENTS to 4342', async () => {
    const co = await ledgerCompany(app, t);
    const rows = await t.db
      .select({ accountId: systemAccounts.accountId })
      .from(systemAccounts)
      .where(
        and(eq(systemAccounts.tenantId, co.tenantId), eq(systemAccounts.role, 'IS_INSTALMENTS')),
      );
    expect(rows).toEqual([{ accountId: co.account('4342') }]);
  });

  it('I-602 last year’s IS is stored and audited', async () => {
    const co = await ledgerCompany(app, t);
    const id = await yearId(co);
    const res = await call(co, 'PUT', `/fiscal-years/${id}/previous-is`, { previousIs: '12500.5' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ id, previousIs: '12500.500' });
    const [fy] = await t.db.select().from(fiscalYears).where(eq(fiscalYears.id, id));
    expect(fy!.previousIs).toBe('12500.500');
    const events = await t.db
      .select({ action: auditEvents.action, details: auditEvents.details })
      .from(auditEvents)
      .where(eq(auditEvents.tenantId, co.tenantId));
    expect(events).toContainEqual({
      action: 'fiscal_year.previous_is_set',
      details: { year: 2027, previousIs: '12500.500' },
    });
    const cleared = await call(co, 'PUT', `/fiscal-years/${id}/previous-is`, { previousIs: null });
    expect(cleared.json()).toEqual({ id, previousIs: null });
  });

  it('I-603 refuses bad amounts and other companies’ years', async () => {
    const a = await ledgerCompany(app, t);
    const b = await ledgerCompany(app, t);
    const id = await yearId(a);
    for (const previousIs of ['-5', '12,5', 'abc', '1.2345']) {
      const res = await call(a, 'PUT', `/fiscal-years/${id}/previous-is`, { previousIs });
      expect(res.statusCode, previousIs).toBe(400);
    }
    const other = await call(b, 'PUT', `/fiscal-years/${id}/previous-is`, { previousIs: '1' });
    expect(other.statusCode).toBe(404);
  });
});

const postedQuick = async (co: Co, body: object) => {
  const res = await call(co, 'POST', '/entries/quick', body);
  expect(res.statusCode, res.body).toBe(201);
  const posted = await call(co, 'POST', `/entries/${res.json().id}/post`);
  expect(posted.statusCode, posted.body).toBe(200);
};

const postedManual = async (co: Co, journal: string, date: string, lines: object[]) => {
  const res = await call(co, 'POST', '/entries', {
    journalId: co.journal(journal),
    date,
    label: 'Acompte provisionnel',
    lines,
  });
  expect(res.statusCode, res.body).toBe(201);
  expect((await call(co, 'POST', `/entries/${res.json().id}/post`)).statusCode).toBe(200);
};

describe('GET /owner/forecast', () => {
  it('I-604 reads the year from the ledger', async () => {
    const co = await ledgerCompany(app, t);
    await postedQuick(co, {
      kind: 'sale',
      date: '2027-03-10',
      reference: 'FV-1',
      partnerName: 'Client SA',
      lines: [{ accountId: co.account('705'), ht: '10000', taxCode: 'TVA19' }],
      stamp: '1',
      rsCode: 'RS_HON_3',
    });
    await postedQuick(co, {
      kind: 'purchase',
      date: '2027-03-12',
      reference: 'FA-1',
      partnerName: 'Fournisseur SARL',
      lines: [{ accountId: co.account('606'), ht: '2000', taxCode: 'TVA19' }],
    });
    await postedManual(co, 'OD', '2027-06-28', [
      { accountId: co.account('4342'), debit: '1000', credit: null },
      { accountId: co.account('5321'), debit: null, credit: '1000' },
    ]);

    const res = await call(co, 'GET', '/owner/forecast?project=false&today=2027-12-31');
    expect(res.statusCode, res.body).toBe(200);
    const f = res.json() as YearEndForecastView;
    expect(f).toMatchObject({
      yearStart: '2027-01-01',
      yearEnd: '2027-12-31',
      projected: false,
      turnoverHt: '10000.000',
      turnoverTtc: '11900.000',
      revenue: '10000.000',
      expenses: '2000.000',
      result: '8000.000',
      is: '1600.000',
      applied: 'IS',
      css: '400.000',
      rsSuffered: '357.000',
      instalmentsPaid: '1000.000',
      previousIs: null,
      instalments: [],
      balance: '643.000',
      balanceDueDate: '2028-03-25',
    });
    expect(f.fiscalYearId).toBe(await yearId(co));
    expect(f.rules.map((r) => r.code)).toContain('IS_RATE');
  });

  it('I-604b uses last year’s IS for the instalments', async () => {
    const co = await ledgerCompany(app, t);
    await call(co, 'PUT', `/fiscal-years/${await yearId(co)}/previous-is`, { previousIs: '3000' });
    const f = (await call(co, 'GET', '/owner/forecast?today=2027-07-01')).json();
    expect(
      f.instalments.map((i: { amount: string; status: string }) => [i.amount, i.status]),
    ).toEqual([
      ['900.000', 'overdue'],
      ['900.000', 'due'],
      ['900.000', 'due'],
    ]);
  });

  it('I-605 without a fiscal year covering today', async () => {
    const co = await ledgerCompany(app, t);
    const res = await call(co, 'GET', '/owner/forecast?today=2030-01-15');
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('NO_FISCAL_YEAR');
  });

  it('I-606 needs a company session', async () => {
    expect((await app.inject({ method: 'GET', url: '/owner/forecast' })).statusCode).toBe(401);
    const u = await signup(app);
    await app.inject({
      method: 'POST',
      url: '/firms',
      headers: { cookie: u.cookie },
      payload: { name: 'Cabinet Test' },
    });
    await t.pool.query('delete from memberships where user_id = $1', [u.userId]);
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: u.email, password: u.password },
      remoteAddress: '10.9.9.8',
    });
    const cookie = `sid=${login.cookies.find((c) => c.name === 'sid')?.value}`;
    const res = await app.inject({ method: 'GET', url: '/owner/forecast', headers: { cookie } });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('NO_COMPANY');
  });
});
