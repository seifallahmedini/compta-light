import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SYSTEM_ACCOUNT_ROLES } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { loadChart } from '../src/seed/chart.js';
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

describe('chart of accounts seed', () => {
  it('loads the NC 01 draft: 601 accounts, parents before children, 20 roles', () => {
    const chart = loadChart();
    expect(chart).toHaveLength(601);
    const seen = new Set<string>();
    for (const row of chart) {
      if (row.parentCode) expect(seen.has(row.parentCode)).toBe(true);
      seen.add(row.code);
    }
    expect(
      chart
        .filter((r) => r.role)
        .map((r) => r.role)
        .sort(),
    ).toEqual([...SYSTEM_ACCOUNT_ROLES].sort());
    expect(chart.find((r) => r.code === '43671')).toMatchObject({
      label: 'TVA collectée',
      isPostable: false,
    });
    expect(chart.find((r) => r.code === '705')).toMatchObject({
      isPostable: true,
      role: 'DEFAULT_REVENUE',
    });
  });

  it('I-010-01 sign-up seeds the chart for the new company', async () => {
    const s = await signup(app);
    const { rows } = await t.pool.query(
      `select count(*)::int as n, count(*) filter (where is_postable)::int as postable,
              count(*) filter (where parent_id is null)::int as roots
       from accounts where tenant_id = $1`,
      [s.tenantId],
    );
    expect(rows[0]).toEqual({ n: 601, postable: 455, roots: 62 });
    const parent = await t.pool.query(
      `select p.code from accounts a join accounts p on p.id = a.parent_id
       where a.tenant_id = $1 and a.code = '436711'`,
      [s.tenantId],
    );
    expect(parent.rows[0].code).toBe('43671');
  });

  it('I-010-02 maps every system role to a postable account', async () => {
    const s = await signup(app);
    const { rows } = await t.pool.query(
      `select sa.role, a.code, a.is_postable from system_accounts sa join accounts a on a.id = sa.account_id
       where sa.tenant_id = $1 order by sa.role`,
      [s.tenantId],
    );
    expect(rows).toHaveLength(SYSTEM_ACCOUNT_ROLES.length);
    expect(rows.every((r) => r.is_postable)).toBe(true);
    const byRole = Object.fromEntries(rows.map((r) => [r.role, r.code]));
    expect(byRole).toMatchObject({
      CLIENTS: '4111',
      SUPPLIERS: '4011',
      TVA_COLLECTED: '436711',
      TVA_DEDUCTIBLE: '43666',
      RS_PAYABLE: '432',
      RS_RECEIVABLE: '4341',
      BANK_DEFAULT: '5321',
    });
  });

  it('I-010-03 rejects a duplicate code within a company', async () => {
    const s = await signup(app);
    await expect(
      t.pool.query(
        `insert into accounts (tenant_id, code, label, is_postable) values ($1, '4111', 'Doublon', true)`,
        [s.tenantId],
      ),
    ).rejects.toThrow(/accounts_tenant_code/);
  });

  it('I-010-04 allows the same code in another company', async () => {
    const a = await signup(app);
    const b = await signup(app);
    const { rows } = await t.pool.query(
      `select count(*)::int as n from accounts where code = '4111' and tenant_id in ($1, $2)`,
      [a.tenantId, b.tenantId],
    );
    expect(rows[0].n).toBe(2);
  });

  it('refuses to map a role to a non-postable account', async () => {
    const s = await signup(app);
    await expect(
      t.pool.query(
        `update system_accounts set account_id = (select id from accounts where tenant_id = $1 and code = '411')
         where tenant_id = $1 and role = 'CLIENTS'`,
        [s.tenantId],
      ),
    ).rejects.toThrow(/postable/);
  });
});
