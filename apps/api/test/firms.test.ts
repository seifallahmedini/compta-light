import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { testConfig } from './helpers.js';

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

describe('firm tables', () => {
  it('I-411 the app role cannot read any firm table', async () => {
    for (const table of ['firms', 'firm_members', 'firm_clients', 'firm_invitations']) {
      const client = await t.pool.connect();
      try {
        await client.query('begin');
        await client.query('set local role app_user');
        await expect(client.query(`select * from ${table}`), table).rejects.toThrow(
          /permission denied/,
        );
      } finally {
        await client.query('rollback');
        client.release();
      }
    }
  });
});
