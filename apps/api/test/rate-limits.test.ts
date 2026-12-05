import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { loadConfig } from '../src/config.js';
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

const login = (email: string, password: string, ip: string, forwardedFor?: string) =>
  app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email, password },
    remoteAddress: ip,
    headers: forwardedFor ? { 'x-forwarded-for': forwardedFor } : {},
  });

describe('rate limits (review fix)', () => {
  it('a spoofed X-Forwarded-For does not give a fresh IP bucket', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      // A different unknown email each time, so only the IP limit can apply.
      const res = await login(`inconnu${i}@test.tn`, 'pas-le-bon', '192.0.2.10', `203.0.113.${i}`);
      statuses.push(res.statusCode);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
    const last = await login('x@test.tn', 'y', '192.0.2.10');
    expect(last.json()).toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      title: 'Trop de tentatives : patientez quelques minutes avant de réessayer',
    });
  });

  it('unknown routes answer in French', async () => {
    const res = await app.inject({ method: 'GET', url: '/nulle-part' });
    expect(res.json()).toMatchObject({ status: 404, title: 'Introuvable' });
  });

  it('five wrong passwords lock that address out of the account, not the real owner', async () => {
    const u = await signup(app);
    for (let i = 0; i < 5; i++) {
      expect((await login(u.email, 'mauvais-mot-de-passe', '198.51.100.7')).statusCode).toBe(401);
    }
    const locked = await login(u.email, u.password, '198.51.100.7');
    expect(locked.statusCode).toBe(429);
    expect(locked.json().code).toBe('TOO_MANY_ATTEMPTS');
    // The owner, from their own address, still gets in.
    expect((await login(u.email, u.password, '203.0.113.200')).statusCode).toBe(200);
  });

  it('a guess spread over many addresses locks the account after 50 failures', async () => {
    const u = await signup(app);
    for (let i = 0; i < 50; i++) {
      await login(u.email, 'mauvais-mot-de-passe', `198.18.${Math.floor(i / 9)}.${(i % 9) + 1}`);
    }
    const res = await login(u.email, u.password, '203.0.113.201');
    expect(res.statusCode).toBe(429);
  });

  it('refuses TRUST_PROXY=true and reads hop counts and address lists', () => {
    const base = { DATABASE_URL: t.url, SESSION_SECRET: 'x'.repeat(32) };
    expect(() => loadConfig({ ...base, TRUST_PROXY: 'true' })).toThrow();
    expect(loadConfig(base).TRUST_PROXY).toBe(false);
    expect(loadConfig({ ...base, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
    expect(loadConfig({ ...base, TRUST_PROXY: '10.0.0.0/8' }).TRUST_PROXY).toBe('10.0.0.0/8');
  });
});
