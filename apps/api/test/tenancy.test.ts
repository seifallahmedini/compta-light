import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { tenants } from '../src/db/schema/index.js';
import { withTenant } from '../src/db/withTenant.js';
import { requireAuth } from '../src/modules/auth/session.js';
import { notFound } from '../src/errors.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { signup, testConfig } from './helpers.js';

let t: TestDatabase;
let app: App;
let a: Awaited<ReturnType<typeof signup>>;
let b: Awaited<ReturnType<typeof signup>>;

beforeAll(async () => {
  t = await createTestDatabase();
  app = await buildApp({ config: testConfig(t.url), pool: t.pool });
  // Probe: fetch a tenant by id through the tenant-scoped path.
  app.get<{ Params: { id: string } }>(
    '/__tenants/:id',
    { preHandler: requireAuth },
    async (request) => {
      const row = await request.tenantTx(
        async (tx) => (await tx.select().from(tenants).where(eq(tenants.id, request.params.id)))[0],
      );
      if (!row) throw notFound();
      return row;
    },
  );
  await app.ready();
  a = await signup(app, { companyName: 'Alpha' });
  b = await signup(app, { companyName: 'Beta' });
});
afterAll(async () => {
  await app.close();
  await t.close();
});

describe('tenant isolation', () => {
  it('I-006-01 a tenant only sees its own data through the API', async () => {
    const resA = await app.inject({
      method: 'GET',
      url: '/company',
      headers: { cookie: a.cookie },
    });
    const resB = await app.inject({
      method: 'GET',
      url: '/company',
      headers: { cookie: b.cookie },
    });
    expect(resA.json().name).toBe('Alpha');
    expect(resB.json().name).toBe('Beta');
  });

  it('I-006-02 raw queries as app_user without a tenant see nothing', async () => {
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      await client.query('set local role app_user');
      const { rows } = await client.query('select * from tenants');
      expect(rows).toHaveLength(0);
      await client.query('rollback');
    } finally {
      client.release();
    }
  });

  it('cannot insert rows for another tenant', async () => {
    await expect(
      withTenant(t.db, a.tenantId, (tx) =>
        tx.insert(tenants).values({ id: b.tenantId, name: 'x', matriculeFiscal: 'x' }),
      ),
    ).rejects.toThrow();
  });

  it('I-006-03 another tenant id in a path param returns 404', async () => {
    const own = await app.inject({
      method: 'GET',
      url: `/__tenants/${a.tenantId}`,
      headers: { cookie: a.cookie },
    });
    const other = await app.inject({
      method: 'GET',
      url: `/__tenants/${b.tenantId}`,
      headers: { cookie: a.cookie },
    });
    expect(own.statusCode).toBe(200);
    expect(other.statusCode).toBe(404);
  });

  it('I-006-04 every tenant table has RLS enabled and a policy', async () => {
    const { rows } = await t.pool.query<{ table: string; rls: boolean; policies: number }>(`
      select c.relname as table, c.relrowsecurity as rls,
             (select count(*)::int from pg_policies p where p.tablename = c.relname) as policies
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
      where c.relkind = 'r'
        and (c.relname = 'tenants' or exists (
          select 1 from information_schema.columns col
          where col.table_schema = 'public' and col.table_name = c.relname and col.column_name = 'tenant_id'))
        and c.relname <> 'sessions'
    `);
    expect(rows.length).toBeGreaterThan(0);
    const missing = rows.filter((r) => !r.rls || r.policies === 0).map((r) => r.table);
    expect(missing).toEqual([]);
  });

  it('app_user cannot read users or sessions', async () => {
    await expect(
      withTenant(t.db, a.tenantId, (tx) => tx.execute(sql`select * from users`)),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/permission denied/) } });
  });
});
