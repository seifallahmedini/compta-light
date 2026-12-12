import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { auditEvents, systemAccounts, fiscalYears } from '../src/db/schema/index.js';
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
