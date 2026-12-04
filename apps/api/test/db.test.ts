import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from './pg.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});

describe('database', () => {
  it('I-003-01 applies migrations on an empty database', async () => {
    const { rows } = await t.pool.query<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    const names = rows.map((r) => r.table_name);
    expect(names).toEqual(expect.arrayContaining(['tenants', 'users', 'memberships', 'sessions']));
  });

  it('I-003-02 returns numeric values as strings', async () => {
    const { rows } = await t.pool.query<{ v: unknown }>(`select 1234.567::numeric(18,3) as v`);
    expect(typeof rows[0]!.v).toBe('string');
    expect(rows[0]!.v).toBe('1234.567');
  });
});
