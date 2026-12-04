import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { testConfig } from './helpers.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});

describe('test-support routes', () => {
  it('creates a tenant with an owner in test mode', async () => {
    const app = await buildApp({ config: testConfig(t.url), pool: t.pool });
    const res = await app.inject({ method: 'POST', url: '/__test/tenants' });
    expect(res.statusCode).toBe(201);
    const { email, password } = res.json();
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email, password },
    });
    expect(login.statusCode).toBe(200);
    await app.close();
  });

  it('I-008-01 is not registered in production', async () => {
    const app = await buildApp({
      config: testConfig(t.url, { NODE_ENV: 'production' }),
      pool: t.pool,
    });
    const res = await app.inject({ method: 'POST', url: '/__test/tenants' });
    expect(res.statusCode).toBe(404);
    await app.close();
  });
});
