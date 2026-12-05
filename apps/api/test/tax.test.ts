import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { TAX_RATES, rateFor, type TaxRate } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { withTenant } from '../src/db/withTenant.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { signup, testConfig } from './helpers.js';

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

describe('tax rates', () => {
  it('I-020-01 every seeded rate is present and readable by a company', async () => {
    const s = await signup(app);
    const res = await app.inject({
      method: 'GET',
      url: '/tax-rates',
      headers: { cookie: s.cookie },
    });
    expect(res.statusCode).toBe(200);
    const rates: TaxRate[] = res.json();
    expect(rates.map((r) => r.code).sort()).toEqual(TAX_RATES.map((r) => r.code).sort());
    expect(rateFor(rates, 'TVA19', '2026-06-01')).toMatchObject({ rateBp: 1900, base: 'HT' });
    expect(rateFor(rates, 'RS_HON_3', '2026-06-01')).toMatchObject({ rateBp: 300, base: 'TTC' });
  });

  it('companies cannot change the shared rates', async () => {
    const s = await signup(app);
    const error = await withTenant(t.db, s.tenantId, (tx) =>
      tx.execute(sql`update tax_rates set rate_bp = 0 where code = 'TVA19'`),
    ).catch((e: Error) => e);
    expect(String((error as Error & { cause?: Error }).cause?.message)).toMatch(
      /permission denied/,
    );
  });
});
