import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { signup, testConfig } from './helpers.js';
import { firmClients } from '../src/db/schema/index.js';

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

type User = Awaited<ReturnType<typeof signup>>;
export const as = (u: User, method: string, url: string, payload?: object) =>
  app.inject({ method: method as 'GET', url, headers: { cookie: u.cookie }, payload });

describe('firms: create and read', () => {
  it('I-421 a signed-in user creates their firm and becomes its admin', async () => {
    const u = await signup(app);
    const res = await as(u, 'POST', '/firms', { name: 'Cabinet Ben Ali' });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ name: 'Cabinet Ben Ali', role: 'admin' });
    const me = (await as(u, 'GET', '/auth/me')).json();
    expect(me.firm).toMatchObject({ name: 'Cabinet Ben Ali', role: 'admin' });
  });

  it('I-422 one firm per user', async () => {
    const u = await signup(app);
    await as(u, 'POST', '/firms', { name: 'Cabinet Un' });
    const again = await as(u, 'POST', '/firms', { name: 'Cabinet Deux' });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('ALREADY_IN_FIRM');
  });

  it('I-423 my firm lists its members and its active clients only', async () => {
    const u = await signup(app);
    const firm = (await as(u, 'POST', '/firms', { name: 'Cabinet Trois' })).json();
    const a = await signup(app, { companyName: 'Client Actif' });
    const b = await signup(app, { companyName: 'Client Parti' });
    await t.db.insert(firmClients).values([
      { firmId: firm.id, tenantId: a.tenantId, createdBy: u.userId },
      {
        firmId: firm.id,
        tenantId: b.tenantId,
        createdBy: u.userId,
        status: 'ended',
        endedAt: new Date(),
      },
    ]);
    const res = await as(u, 'GET', '/firm');
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.members).toEqual([
      expect.objectContaining({ userId: u.userId, email: u.email, role: 'admin' }),
    ]);
    expect(body.clients.map((c: { name: string }) => c.name)).toEqual(['Client Actif']);
    expect(body.invitations).toEqual([]);
    const me = (await as(u, 'GET', '/auth/me')).json();
    expect(me.firm.role).toBe('admin');
  });

  it('I-424 without a firm: 404, and no firm on /auth/me', async () => {
    const u = await signup(app);
    expect((await as(u, 'GET', '/firm')).statusCode).toBe(404);
    expect((await as(u, 'GET', '/auth/me')).json().firm).toBeNull();
  });
});

describe('firm-only sessions', () => {
  /** A firm admin whose only company link is removed, so they have a firm but no company. */
  async function firmMemberWithoutCompany() {
    const u = await signup(app);
    await as(u, 'POST', '/firms', { name: 'Cabinet Sans Société' });
    await t.pool.query('delete from memberships where user_id = $1', [u.userId]);
    const res = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: u.email, password: u.password },
      remoteAddress: '10.9.9.9',
    });
    return { ...u, res, cookie: `sid=${res.cookies.find((c) => c.name === 'sid')?.value}` };
  }

  it('I-425 a firm member without a company signs in to the firm', async () => {
    const u = await firmMemberWithoutCompany();
    expect(u.res.statusCode, u.res.body).toBe(200);
    expect(u.res.json().tenantId).toBeNull();
    const me = (await as(u, 'GET', '/auth/me')).json();
    expect(me).toMatchObject({ tenant: null, role: null, memberships: [] });
    expect(me.firm.name).toBe('Cabinet Sans Société');
  });

  it('I-426 company routes ask to open a client file', async () => {
    const u = await firmMemberWithoutCompany();
    for (const url of ['/entries', '/dashboard', '/company']) {
      const res = await as(u, 'GET', url);
      expect(res.statusCode, url).toBe(409);
      expect(res.json().code).toBe('NO_COMPANY');
    }
    expect((await as(u, 'GET', '/firm')).statusCode).toBe(200);
  });

  it('I-427 switching to a company with a membership opens it', async () => {
    const u = await firmMemberWithoutCompany();
    const other = await signup(app);
    await t.pool.query(
      `insert into memberships (tenant_id, user_id, role) values ($1, $2, 'accountant')`,
      [other.tenantId, u.userId],
    );
    const res = await as(u, 'POST', '/auth/switch', { tenantId: other.tenantId });
    expect(res.statusCode, res.body).toBe(200);
    const cookie = `sid=${res.cookies.find((c) => c.name === 'sid')!.value}`;
    const company = await app.inject({ method: 'GET', url: '/company', headers: { cookie } });
    expect(company.statusCode).toBe(200);
  });

  it('I-428 no firm and no company: refused; leaving the firm ends a firm-only session', async () => {
    const lone = await signup(app);
    await t.pool.query('delete from memberships where user_id = $1', [lone.userId]);
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: lone.email, password: lone.password },
      remoteAddress: '10.9.9.8',
    });
    expect(login.statusCode).toBe(403);
    expect(login.json().code).toBe('NO_MEMBERSHIP');

    const u = await firmMemberWithoutCompany();
    await t.pool.query('delete from firm_members where user_id = $1', [u.userId]);
    expect((await as(u, 'GET', '/auth/me')).statusCode).toBe(401);
  });
});
