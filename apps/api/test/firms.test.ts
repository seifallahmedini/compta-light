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

describe('firm collaborators', () => {
  const tokenOf = (link: string) => link.split('/').pop()!;
  async function firmWithAdmin(name = 'Cabinet Équipe') {
    const admin = await signup(app);
    const firm = (await as(admin, 'POST', '/firms', { name })).json();
    return { admin, firm };
  }
  const accept = (token: string, payload: object, remoteAddress = '10.8.0.1') =>
    app.inject({
      method: 'POST',
      url: `/firm-invitations/${token}/accept`,
      payload,
      remoteAddress,
    });

  it('I-431 only an admin creates an invitation link', async () => {
    const { admin } = await firmWithAdmin();
    const res = await as(admin, 'POST', '/firm/invitations', { email: 'Sami@Cabinet.tn' });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ email: 'sami@cabinet.tn' });
    expect(res.json().link).toMatch(/\/invitation-cabinet\/[\w-]{40,}$/);
    const preview = await app.inject({
      method: 'GET',
      url: `/firm-invitations/${tokenOf(res.json().link)}`,
    });
    expect(preview.json()).toMatchObject({
      firmName: 'Cabinet Équipe',
      email: 'sami@cabinet.tn',
      existingUser: false,
    });
    expect((await as(admin, 'GET', '/firm')).json().invitations).toHaveLength(1);
  });

  it('I-432 a new person accepts, joins as collaborator and is signed in to the firm', async () => {
    const { admin } = await firmWithAdmin();
    const { link } = (await as(admin, 'POST', '/firm/invitations', { email: 'new@cab.tn' })).json();
    const res = await accept(tokenOf(link), {
      fullName: 'Sami',
      password: 'correct-horse-battery',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().tenantId).toBeNull();
    const cookie = `sid=${res.cookies.find((c) => c.name === 'sid')!.value}`;
    const me = (await app.inject({ method: 'GET', url: '/auth/me', headers: { cookie } })).json();
    expect(me.firm).toMatchObject({ name: 'Cabinet Équipe', role: 'collaborator' });
    expect(me.tenant).toBeNull();
    const firm = (await as(admin, 'GET', '/firm')).json();
    expect(firm.members.map((m: { role: string }) => m.role)).toEqual(['admin', 'collaborator']);
    expect(firm.invitations).toEqual([]);
  });

  it('I-433 an existing account accepts with its password', async () => {
    const { admin } = await firmWithAdmin();
    const existing = await signup(app);
    const { link } = (
      await as(admin, 'POST', '/firm/invitations', { email: existing.email })
    ).json();
    expect((await accept(tokenOf(link), { password: 'wrong-password-1' })).statusCode).toBe(401);
    const ok = await accept(tokenOf(link), { password: existing.password });
    expect(ok.statusCode, ok.body).toBe(200);
    // They keep their own company: the session opens it.
    expect(ok.json().tenantId).toBe(existing.tenantId);
  });

  it('I-434 a link is single use; revoked or expired links are gone', async () => {
    const { admin } = await firmWithAdmin();
    const first = (await as(admin, 'POST', '/firm/invitations', { email: 'a@cab.tn' })).json();
    await accept(tokenOf(first.link), { password: 'correct-horse-battery' });
    expect(
      (await accept(tokenOf(first.link), { password: 'correct-horse-battery' })).statusCode,
    ).toBe(410);

    const second = (await as(admin, 'POST', '/firm/invitations', { email: 'b@cab.tn' })).json();
    expect((await as(admin, 'DELETE', `/firm/invitations/${second.id}`)).statusCode).toBe(204);
    expect(
      (await accept(tokenOf(second.link), { password: 'correct-horse-battery' })).statusCode,
    ).toBe(410);

    const third = (await as(admin, 'POST', '/firm/invitations', { email: 'c@cab.tn' })).json();
    await t.pool.query(
      `update firm_invitations set expires_at = now() - interval '1 day' where id = $1`,
      [third.id],
    );
    expect(
      (await accept(tokenOf(third.link), { password: 'correct-horse-battery' })).statusCode,
    ).toBe(410);
  });

  it('I-435 someone already in a firm cannot join another', async () => {
    const { admin } = await firmWithAdmin('Cabinet A');
    const other = await firmWithAdmin('Cabinet B');
    const { link } = (
      await as(admin, 'POST', '/firm/invitations', { email: other.admin.email })
    ).json();
    const res = await accept(tokenOf(link), { password: other.admin.password });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('ALREADY_IN_FIRM');
  });

  it('I-436 removing a collaborator removes their client access; an admin cannot remove themselves', async () => {
    const { admin, firm } = await firmWithAdmin();
    const { link } = (await as(admin, 'POST', '/firm/invitations', { email: 'col@cab.tn' })).json();
    const joined = await accept(tokenOf(link), { password: 'correct-horse-battery' });
    const colId = joined.json().userId;
    const client = await signup(app, { companyName: 'Client Équipe' });
    await t.db
      .insert(firmClients)
      .values({ firmId: firm.id, tenantId: client.tenantId, createdBy: admin.userId });
    await t.pool.query(
      `insert into memberships (tenant_id, user_id, role) values ($1, $2, 'accountant')`,
      [client.tenantId, colId],
    );
    await t.pool.query(
      `insert into sessions (id, user_id, tenant_id, expires_at) values ('s-col', $1, $2, now() + interval '1 day')`,
      [colId, client.tenantId],
    );
    expect((await as(admin, 'DELETE', `/firm/members/${admin.userId}`)).statusCode).toBe(409);
    const res = await as(admin, 'DELETE', `/firm/members/${colId}`);
    expect(res.statusCode, res.body).toBe(204);
    const left = await t.pool.query(
      `select (select count(*) from memberships where user_id = $1)::int as m,
              (select count(*) from sessions where user_id = $1 and tenant_id = $2)::int as s,
              (select count(*) from firm_members where user_id = $1)::int as f`,
      [colId, client.tenantId],
    );
    expect(left.rows[0]).toEqual({ m: 0, s: 0, f: 0 });
    const audit = await t.pool.query(
      `select action from audit_events where tenant_id = $1 order by created_at`,
      [client.tenantId],
    );
    expect(audit.rows.map((r) => r.action)).toContain('firm.access_revoked');
  });
});

describe('client files', () => {
  async function firmWithCollaborator() {
    const admin = await signup(app);
    const firm = (await as(admin, 'POST', '/firms', { name: 'Cabinet Dossiers' })).json();
    const { link } = (
      await as(admin, 'POST', '/firm/invitations', { email: `col-${Date.now()}@cab.tn` })
    ).json();
    const res = await app.inject({
      method: 'POST',
      url: `/firm-invitations/${link.split('/').pop()}/accept`,
      payload: { password: 'correct-horse-battery' },
      remoteAddress: '10.7.0.1',
    });
    const col = {
      userId: res.json().userId as string,
      cookie: `sid=${res.cookies.find((c) => c.name === 'sid')!.value}`,
    };
    return { admin, firm, col };
  }
  const newClient = {
    name: 'Société Dar El Kitab',
    matriculeFiscal: '4567891/D/A/M/000',
    fiscalYear: 2027,
  };

  it('I-441 creating a client file seeds it, opens its year and links it to the firm', async () => {
    const { admin, firm } = await firmWithCollaborator();
    const res = await as(admin, 'POST', '/firm/clients', newClient);
    expect(res.statusCode, res.body).toBe(201);
    const { tenantId } = res.json();
    const q = await t.pool.query(
      `select
        (select name from tenants where id = $1) as name,
        (select matricule_fiscal from tenants where id = $1) as mf,
        (select count(*)::int from accounts where tenant_id = $1) > 100 as chart,
        (select count(*)::int from journals where tenant_id = $1) as journals,
        (select year from fiscal_years where tenant_id = $1) as year,
        (select count(*)::int from periods where tenant_id = $1) as periods,
        (select status from firm_clients where tenant_id = $1 and firm_id = $2) as link,
        (select role from memberships where tenant_id = $1 and user_id = $3) as role,
        (select action from audit_events where tenant_id = $1) as audit`,
      [tenantId, firm.id, admin.userId],
    );
    expect(q.rows[0]).toEqual({
      name: 'Société Dar El Kitab',
      mf: '4567891DAM000',
      chart: true,
      journals: 5,
      year: 2027,
      periods: 12,
      link: 'active',
      role: 'accountant',
      audit: 'firm.client_created',
    });
  });

  it('I-442 a collaborator who creates a client gets access; others do not', async () => {
    const { admin, col } = await firmWithCollaborator();
    const res = await app.inject({
      method: 'POST',
      url: '/firm/clients',
      headers: { cookie: col.cookie },
      payload: newClient,
    });
    expect(res.statusCode, res.body).toBe(201);
    const { tenantId } = res.json();
    const members = await t.pool.query(
      'select user_id from memberships where tenant_id = $1 order by user_id',
      [tenantId],
    );
    expect(members.rows.map((r) => r.user_id).sort()).toEqual([admin.userId, col.userId].sort());
    const firm = (await as(admin, 'GET', '/firm')).json();
    expect(firm.clients[0].assignees).toEqual([col.userId]);
  });

  it('I-443 invalid MF is refused; without a firm, 404', async () => {
    const { admin } = await firmWithCollaborator();
    const bad = await as(admin, 'POST', '/firm/clients', { ...newClient, matriculeFiscal: '12' });
    expect(bad.statusCode).toBe(400);
    const lone = await signup(app);
    expect((await as(lone, 'POST', '/firm/clients', newClient)).statusCode).toBe(404);
  });

  it('I-444 sign-up still creates a seeded company with its owner', async () => {
    const u = await signup(app);
    const q = await t.pool.query(
      `select (select role from memberships where tenant_id = $1 and user_id = $2) as role,
              (select count(*)::int from journals where tenant_id = $1) as journals`,
      [u.tenantId, u.userId],
    );
    expect(q.rows[0]).toEqual({ role: 'owner', journals: 5 });
  });
});

describe('assignments and ending a link', () => {
  async function setup() {
    const admin = await signup(app);
    const firm = (await as(admin, 'POST', '/firms', { name: 'Cabinet Affectations' })).json();
    const invite = async (email: string, ip: string) => {
      const { link } = (await as(admin, 'POST', '/firm/invitations', { email })).json();
      const res = await app.inject({
        method: 'POST',
        url: `/firm-invitations/${link.split('/').pop()}/accept`,
        payload: { password: 'correct-horse-battery' },
        remoteAddress: ip,
      });
      return {
        userId: res.json().userId as string,
        cookie: `sid=${res.cookies.find((c) => c.name === 'sid')!.value}`,
      };
    };
    const stamp = Date.now();
    const col = await invite(`col-${stamp}@cab.tn`, '10.6.0.1');
    const other = await invite(`other-${stamp}@cab.tn`, '10.6.0.2');
    const { tenantId } = (
      await as(admin, 'POST', '/firm/clients', {
        name: 'Client Affecté',
        matriculeFiscal: '1111111/A/A/M/000',
        fiscalYear: 2027,
      })
    ).json();
    return { admin, firm, col, other, tenantId };
  }
  const call = (who: { cookie: string }, method: string, url: string, payload?: object) =>
    app.inject({ method: method as 'GET', url, headers: { cookie: who.cookie }, payload });
  const switchTo = async (who: { cookie: string }, tenantId: string) => {
    const res = await call(who, 'POST', '/auth/switch', { tenantId });
    return {
      status: res.statusCode,
      cookie: `sid=${res.cookies.find((c) => c.name === 'sid')?.value}`,
    };
  };

  it('I-451 assigning gives the collaborator access to the client', async () => {
    const { admin, col, tenantId } = await setup();
    expect((await switchTo(col, tenantId)).status).toBe(404);
    const res = await as(admin, 'PUT', `/firm/clients/${tenantId}/assignees`, {
      userIds: [col.userId],
    });
    expect(res.statusCode, res.body).toBe(204);
    const opened = await switchTo(col, tenantId);
    expect(opened.status).toBe(200);
    expect((await call(opened, 'GET', '/company')).json().name).toBe('Client Affecté');
    const audit = await t.pool.query('select action from audit_events where tenant_id = $1', [
      tenantId,
    ]);
    expect(audit.rows.map((r) => r.action)).toContain('firm.access_granted');
  });

  it('I-452 unassigning removes access and ends their sessions on that client', async () => {
    const { admin, col, tenantId } = await setup();
    await as(admin, 'PUT', `/firm/clients/${tenantId}/assignees`, { userIds: [col.userId] });
    const opened = await switchTo(col, tenantId);
    await as(admin, 'PUT', `/firm/clients/${tenantId}/assignees`, { userIds: [] });
    expect((await call(opened, 'GET', '/company')).statusCode).toBe(401);
    expect((await switchTo(col, tenantId)).status).toBe(401);
  });

  it('I-453 only admins assign, and only their own collaborators', async () => {
    const { col, other, tenantId, admin } = await setup();
    expect(
      (await call(col, 'PUT', `/firm/clients/${tenantId}/assignees`, { userIds: [col.userId] }))
        .statusCode,
    ).toBe(403);
    const stranger = await signup(app);
    expect(
      (
        await as(admin, 'PUT', `/firm/clients/${tenantId}/assignees`, {
          userIds: [other.userId, stranger.userId],
        })
      ).statusCode,
    ).toBe(400);
  });

  it('I-454 a client of another firm is not found', async () => {
    const a = await setup();
    const b = await setup();
    expect(
      (
        await as(a.admin, 'PUT', `/firm/clients/${b.tenantId}/assignees`, {
          userIds: [a.col.userId],
        })
      ).statusCode,
    ).toBe(404);
    expect((await as(a.admin, 'POST', `/firm/clients/${b.tenantId}/end`)).statusCode).toBe(404);
  });

  it('I-455 ending a link removes the firm’s access, keeps the gérant, and is audited', async () => {
    const { admin, col, tenantId } = await setup();
    await as(admin, 'PUT', `/firm/clients/${tenantId}/assignees`, { userIds: [col.userId] });
    const gerant = await signup(app);
    await t.pool.query(
      `insert into memberships (tenant_id, user_id, role) values ($1, $2, 'owner')`,
      [tenantId, gerant.userId],
    );
    const opened = await switchTo(col, tenantId);
    const res = await as(admin, 'POST', `/firm/clients/${tenantId}/end`);
    expect(res.statusCode, res.body).toBe(204);
    const q = await t.pool.query(
      `select (select status from firm_clients where tenant_id = $1) as status,
              (select array_agg(role::text) from memberships where tenant_id = $1) as roles`,
      [tenantId],
    );
    expect(q.rows[0]).toEqual({ status: 'ended', roles: ['owner'] });
    expect((await call(opened, 'GET', '/company')).statusCode).toBe(401);
    const audit = await t.pool.query('select action from audit_events where tenant_id = $1', [
      tenantId,
    ]);
    expect(audit.rows.map((r) => r.action)).toContain('firm.client_ended');
    expect((await as(admin, 'GET', '/firm')).json().clients).toEqual([]);
  });

  it('I-456 a firm admin may invite the client’s gérant while the link is active', async () => {
    const { admin, col, tenantId } = await setup();
    await as(admin, 'PUT', `/firm/clients/${tenantId}/assignees`, { userIds: [col.userId] });
    const asAdmin = await switchTo(admin, tenantId);
    const invite = await call(asAdmin, 'POST', '/invitations', {
      email: 'gerant@client.tn',
      role: 'owner',
    });
    expect(invite.statusCode, invite.body).toBe(201);
    const asCol = await switchTo(col, tenantId);
    expect(
      (await call(asCol, 'POST', '/invitations', { email: 'x@client.tn', role: 'owner' }))
        .statusCode,
    ).toBe(403);
    // After the link ends, the admin has no access to the company (signed in to the firm only).
    // (switching replaced the admin's first session: use the new one for firm routes too)
    expect((await call(asAdmin, 'POST', `/firm/clients/${tenantId}/end`)).statusCode).toBe(204);
    expect(
      (await call(asAdmin, 'POST', '/invitations', { email: 'y@client.tn', role: 'owner' }))
        .statusCode,
    ).toBe(409);
  });

  it('I-457 a company is run by one firm at a time', async () => {
    const a = await setup();
    const b = await setup();
    await expect(
      t.db.insert(firmClients).values({
        firmId: b.firm.id,
        tenantId: a.tenantId,
        createdBy: b.admin.userId,
      }),
    ).rejects.toThrow();
  });
});

describe('GET /firm/portfolio', () => {
  async function firm(name: string) {
    const admin = await signup(app);
    await as(admin, 'POST', '/firms', { name });
    const { link } = (
      await as(admin, 'POST', '/firm/invitations', {
        email: `c-${Date.now()}-${Math.random()}@cab.tn`.toLowerCase(),
      })
    ).json();
    const res = await app.inject({
      method: 'POST',
      url: `/firm-invitations/${link.split('/').pop()}/accept`,
      payload: { password: 'correct-horse-battery', fullName: 'Sami Collab' },
      remoteAddress: '10.5.0.1',
    });
    const col = {
      userId: res.json().userId as string,
      cookie: `sid=${res.cookies.find((c) => c.name === 'sid')!.value}`,
    };
    const client = async (n: string) =>
      (
        await as(admin, 'POST', '/firm/clients', {
          name: n,
          matriculeFiscal: '2222222/A/A/M/000',
          fiscalYear: 2027,
        })
      ).json().tenantId as string;
    return { admin, col, client };
  }
  const portfolio = async (who: { cookie: string }, today = '2027-02-05') => {
    const res = await app.inject({
      method: 'GET',
      url: `/firm/portfolio?today=${today}`,
      headers: { cookie: who.cookie },
    });
    return { status: res.statusCode, rows: res.json() };
  };
  /** A draft dated in January, written as the admin inside the client. */
  async function draftIn(admin: { cookie: string }, tenantId: string) {
    const sw = await app.inject({
      method: 'POST',
      url: '/auth/switch',
      headers: { cookie: admin.cookie },
      payload: { tenantId },
    });
    const cookie = `sid=${sw.cookies.find((c) => c.name === 'sid')!.value}`;
    const accounts = (
      await app.inject({ method: 'GET', url: '/accounts', headers: { cookie } })
    ).json();
    await app.inject({
      method: 'POST',
      url: '/entries/quick',
      headers: { cookie },
      payload: {
        kind: 'sale',
        date: '2027-01-20',
        reference: 'FV-1',
        partnerName: 'Client comptoir',
        lines: [
          {
            accountId: accounts.find((a: { code: string }) => a.code === '705').id,
            ht: '1000',
            taxCode: 'TVA19',
          },
        ],
        stamp: '1',
      },
    });
    return { cookie };
  }

  it('I-461 an admin sees every active client with its own status', async () => {
    const f = await firm('Cabinet Portefeuille');
    const quiet = await f.client('Client Calme');
    const busy = await f.client('Client Occupé');
    const admin = await draftIn(f.admin, busy);
    const { status, rows } = await portfolio(admin);
    expect(status).toBe(200);
    const byName = Object.fromEntries(rows.map((r: { name: string }) => [r.name, r]));
    expect(byName['Client Occupé']).toMatchObject({
      tenantId: busy,
      status: 'blocked',
      month: '2027-01',
      draftCount: 1,
      drafts: 1,
      toPay: '0.000',
    });
    expect(byName['Client Calme']).toMatchObject({ tenantId: quiet, status: 'todo', drafts: 0 });
  });

  it('I-462 a collaborator sees only their clients, with assignee names', async () => {
    const f = await firm('Cabinet Collab');
    const mine = await f.client('Client du Collab');
    await f.client('Client Autre');
    await as(f.admin, 'PUT', `/firm/clients/${mine}/assignees`, { userIds: [f.col.userId] });
    const { rows } = await portfolio(f.col);
    expect(rows.map((r: { name: string }) => r.name)).toEqual(['Client du Collab']);
    expect(rows[0].assignees).toEqual([{ userId: f.col.userId, name: 'Sami Collab' }]);
  });

  it('I-463 figures never mix clients or firms', async () => {
    const a = await firm('Cabinet A');
    const b = await firm('Cabinet B');
    const a1 = await a.client('A1');
    const b1 = await b.client('B1');
    await draftIn(b.admin, b1);
    const { rows } = await portfolio(a.admin);
    expect(rows.map((r: { tenantId: string }) => r.tenantId)).toEqual([a1]);
    expect(rows[0].drafts).toBe(0);
  });

  it('I-464 ended clients leave the portfolio', async () => {
    const f = await firm('Cabinet Fin');
    const gone = await f.client('Client Parti');
    await as(f.admin, 'POST', `/firm/clients/${gone}/end`);
    expect((await portfolio(f.admin)).rows).toEqual([]);
  });

  it('I-465 without a firm: 404', async () => {
    const u = await signup(app);
    expect((await portfolio(u)).status).toBe(404);
  });

  it('I-466 fifty clients answer in under 1.5 s', async () => {
    const f = await firm('Cabinet Cinquante');
    for (let i = 0; i < 50; i++) await f.client(`Client ${String(i).padStart(2, '0')}`);
    const started = performance.now();
    const { rows } = await portfolio(f.admin);
    const elapsed = performance.now() - started;
    expect(rows).toHaveLength(50);
    expect(elapsed).toBeLessThan(1500);
  }, 120_000);
});

describe('ending the link from inside the client', () => {
  it('I-458 the admin who ends it stays signed in to the firm', async () => {
    const admin = await signup(app);
    await as(admin, 'POST', '/firms', { name: 'Cabinet Sortie' });
    const { tenantId } = (
      await as(admin, 'POST', '/firm/clients', {
        name: 'Client Sortant',
        matriculeFiscal: '3333333/A/A/M/000',
        fiscalYear: 2027,
      })
    ).json();
    const sw = await as(admin, 'POST', '/auth/switch', { tenantId });
    const cookie = `sid=${sw.cookies.find((c) => c.name === 'sid')!.value}`;
    const end = await app.inject({
      method: 'POST',
      url: `/firm/clients/${tenantId}/end`,
      headers: { cookie },
    });
    expect(end.statusCode).toBe(204);
    const me = await app.inject({ method: 'GET', url: '/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json().tenant?.id ?? null).not.toBe(tenantId);
    expect(me.json().firm.name).toBe('Cabinet Sortie');
  });
});
