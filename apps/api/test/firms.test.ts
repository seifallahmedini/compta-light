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
