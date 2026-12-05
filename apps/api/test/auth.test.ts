import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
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

const login = (email: string, password: string) =>
  app.inject({ method: 'POST', url: '/auth/login', payload: { email, password } });

describe('auth', () => {
  it('I-005-01 sign-up creates tenant, user and owner membership atomically', async () => {
    const s = await signup(app, { companyName: 'TitanCore SUARL' });
    const { rows } = await t.pool.query(
      `select t.name, m.role from memberships m join tenants t on t.id = m.tenant_id where m.user_id = $1`,
      [s.userId],
    );
    expect(rows).toEqual([{ name: 'TitanCore SUARL', role: 'owner' }]);
    const me = await app.inject({ method: 'GET', url: '/auth/me', headers: { cookie: s.cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ role: 'owner', tenant: { name: 'TitanCore SUARL' } });
  });

  it('sign-up is rolled back as a whole when a step fails', async () => {
    const before = await t.pool.query(`select count(*)::int as n from tenants`);
    const res = await app.inject({
      method: 'POST',
      url: '/auth/signup',
      payload: {
        companyName: 'X'.repeat(5),
        matriculeFiscal: '1',
        email: 'ok@test.tn',
        password: 'p'.repeat(201),
      },
    });
    expect(res.statusCode).toBe(400);
    const after = await t.pool.query(`select count(*)::int as n from tenants`);
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it('I-005-02 rejects a duplicate email', async () => {
    const s = await signup(app);
    const res = await app.inject({
      method: 'POST',
      url: '/auth/signup',
      payload: {
        companyName: 'Autre',
        matriculeFiscal: '9',
        email: s.email.toUpperCase(),
        password: 'correct-horse-battery',
      },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('EMAIL_TAKEN');
  });

  it('I-005-03 login sets an httpOnly SameSite=Lax cookie', async () => {
    const s = await signup(app);
    const res = await login(s.email, s.password);
    expect(res.statusCode).toBe(200);
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(/sid=/);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Lax/);
  });

  it('I-005-04 wrong password gives a generic 401', async () => {
    const s = await signup(app);
    const wrong = await login(s.email, 'not-the-password');
    const unknown = await login('nobody@test.tn', 'not-the-password');
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json().title).toBe(unknown.json().title);
  });

  it('I-005-05 logout invalidates the session', async () => {
    const s = await signup(app);
    const out = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { cookie: s.cookie },
    });
    expect(out.statusCode).toBe(204);
    const me = await app.inject({ method: 'GET', url: '/auth/me', headers: { cookie: s.cookie } });
    expect(me.statusCode).toBe(401);
  });

  it('I-005-06 stores the password hashed with argon2id (WebAssembly, no native build)', async () => {
    const s = await signup(app);
    const { rows } = await t.pool.query(`select password_hash from users where id = $1`, [
      s.userId,
    ]);
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
    expect(rows[0].password_hash).not.toContain(s.password);
  });

  it('stores only a hash of the session token', async () => {
    const s = await signup(app);
    const token = s.cookie.split('=')[1]!;
    const { rows } = await t.pool.query(`select id from sessions where user_id = $1`, [s.userId]);
    expect(rows[0].id).not.toBe(token);
    expect(rows[0].id).toHaveLength(64);
  });

  it('I-005-07 rate-limits login after 10 attempts per minute', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/login',
        payload: { email: `brute${i}@test.tn`, password: 'guess' }, // distinct emails: the per-account lock is tested elsewhere
        remoteAddress: '10.9.9.9',
      });
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes[10]).toBe(429);
  });
});
