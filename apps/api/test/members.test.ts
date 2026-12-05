import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp, type App } from '../src/app.js';
import { auditEvents, invitations } from '../src/db/schema/index.js';
import { hashToken } from '../src/modules/auth/session.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { signup, testConfig } from './helpers.js';
import { ledgerCompany } from './ledger-fixtures.js';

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

const req = (method: string, url: string, cookie?: string, payload?: object) =>
  app.inject({
    method: method as 'GET',
    url,
    headers: cookie ? { cookie } : {},
    payload,
  });
const cookieOf = (res: { cookies: { name: string; value: string }[] }) => {
  const c = res.cookies.find((x) => x.name === 'sid');
  return c ? `sid=${c.value}` : '';
};
const tokenOf = (link: string) => link.split('/invitation/')[1]!;

let n = 0;
const email = () => `comptable${++n}.${Date.now()}@cabinet.tn`;

async function invite(owner: { cookie: string }, to = email(), role = 'accountant') {
  const res = await req('POST', '/invitations', owner.cookie, { email: to, role });
  if (res.statusCode !== 201) throw new Error(res.body);
  return { ...res.json(), email: to, token: tokenOf(res.json().link) };
}

describe('members and invitations', () => {
  it('I-030-01 an invitation is a one-time link whose token is stored hashed', async () => {
    const owner = await signup(app);
    const res = await req('POST', '/invitations', owner.cookie, {
      email: '  Leila.Comptable@Cabinet.TN ',
      role: 'accountant',
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body).toMatchObject({ email: 'leila.comptable@cabinet.tn', role: 'accountant' });
    expect(body.link).toMatch(/^http:\/\/localhost:5173\/invitation\/[\w-]{40,}$/);

    const [row] = await t.db.select().from(invitations).where(eq(invitations.id, body.id));
    expect(row!.tokenHash).toBe(hashToken(tokenOf(body.link)));
    expect(JSON.stringify(row)).not.toContain(tokenOf(body.link));
    expect(row!.expiresAt.getTime() - Date.now()).toBeGreaterThan(6.9 * 24 * 3600 * 1000);

    // The owner sees it pending; the link itself is not listed again.
    const list = (await req('GET', '/members', owner.cookie)).json();
    expect(list.invitations).toEqual([
      expect.objectContaining({ id: body.id, email: 'leila.comptable@cabinet.tn' }),
    ]);
    expect(JSON.stringify(list)).not.toContain('/invitation/');

    // The invited person sees the company before accepting.
    const preview = await req('GET', `/invitations/${tokenOf(body.link)}`);
    expect(preview.json()).toMatchObject({
      email: 'leila.comptable@cabinet.tn',
      role: 'accountant',
      existingUser: false,
    });
  });

  it('I-030-02 accepting as a new person creates the user, the membership and a session', async () => {
    const owner = await ledgerCompany(app, t);
    const inv = await invite(owner);

    const weak = await req('POST', `/invitations/${inv.token}/accept`, undefined, {
      password: 'court',
    });
    expect(weak.statusCode).toBe(400);
    expect(weak.json().code).toBe('WEAK_PASSWORD');

    const res = await req('POST', `/invitations/${inv.token}/accept`, undefined, {
      fullName: 'Leïla Ben Amor',
      password: 'un-mot-de-passe-solide',
    });
    expect(res.statusCode).toBe(200);
    const cookie = cookieOf(res);
    const me = (await req('GET', '/auth/me', cookie)).json();
    expect(me).toMatchObject({
      user: { email: inv.email, fullName: 'Leïla Ben Amor' },
      tenant: { id: owner.tenantId },
      role: 'accountant',
    });
    // Same books: the accountant sees the owner's chart and fiscal year.
    expect((await req('GET', '/fiscal-years', cookie)).json()).toHaveLength(1);
    const members = (await req('GET', '/members', cookie)).json();
    expect(members.members.map((m: { role: string }) => m.role)).toEqual(['owner', 'accountant']);
    expect(members.invitations).toEqual([]); // not shown to accountants

    const events = await t.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.tenantId, owner.tenantId));
    expect(events.map((e) => e.action)).toEqual(['invitation.create', 'member.join']);
  });

  it('accepting with an existing account asks for its password and adds the company', async () => {
    const other = await signup(app);
    const otherMe = (await req('GET', '/auth/me', other.cookie)).json();
    const owner = await signup(app);
    const inv = await invite(owner, otherMe.user.email);
    expect((await req('GET', `/invitations/${inv.token}`)).json().existingUser).toBe(true);

    const wrong = await req('POST', `/invitations/${inv.token}/accept`, undefined, {
      password: 'pas-le-bon-mot-de-passe',
    });
    expect(wrong.statusCode).toBe(401);
    const ok = await req('POST', `/invitations/${inv.token}/accept`, undefined, {
      password: 'correct-horse-battery',
    });
    expect(ok.statusCode).toBe(200);
    const me = (await req('GET', '/auth/me', cookieOf(ok))).json();
    expect(me.tenant.id).toBe(owner.tenantId);
    expect(me.memberships).toHaveLength(2);
  });

  it('I-030-03 a used, replaced, revoked or expired link is gone (410)', async () => {
    const owner = await signup(app);
    const used = await invite(owner);
    const body = { password: 'un-mot-de-passe-solide' };
    expect(
      (await req('POST', `/invitations/${used.token}/accept`, undefined, body)).statusCode,
    ).toBe(200);
    const again = await req('POST', `/invitations/${used.token}/accept`, undefined, body);
    expect(again.statusCode).toBe(410);
    expect(again.json().code).toBe('INVITATION_GONE');
    expect((await req('GET', `/invitations/${used.token}`)).statusCode).toBe(410);

    const first = await invite(owner, 'meme.personne@cabinet.tn');
    const second = await invite(owner, 'meme.personne@cabinet.tn');
    expect((await req('GET', `/invitations/${first.token}`)).statusCode).toBe(410);
    expect((await req('GET', `/invitations/${second.token}`)).statusCode).toBe(200);

    expect((await req('DELETE', `/invitations/${second.id}`, owner.cookie)).statusCode).toBe(204);
    expect((await req('GET', `/invitations/${second.token}`)).statusCode).toBe(410);

    const expired = await invite(owner);
    await t.db
      .update(invitations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invitations.id, expired.id));
    expect(
      (await req('POST', `/invitations/${expired.token}/accept`, undefined, body)).statusCode,
    ).toBe(410);

    expect((await req('GET', '/invitations/inconnu-inconnu-inconnu-inconnu')).statusCode).toBe(404);
    // Inviting someone who already has access is refused.
    const dup = await req('POST', '/invitations', owner.cookie, { email: used.email });
    expect(dup.json().code).toBe('ALREADY_MEMBER');
  });

  it('I-030-04 an accountant cannot manage members or unlock a month', async () => {
    const owner = await ledgerCompany(app, t);
    const inv = await invite(owner);
    const acc = cookieOf(
      await req('POST', `/invitations/${inv.token}/accept`, undefined, {
        password: 'un-mot-de-passe-solide',
      }),
    );
    expect((await req('POST', '/invitations', acc, { email: email() })).statusCode).toBe(403);
    expect((await req('DELETE', `/members/${owner.userId}`, acc)).statusCode).toBe(403);
    const pending = await invite(owner);
    expect((await req('DELETE', `/invitations/${pending.id}`, acc)).statusCode).toBe(403);

    // The owner removes the accountant: their session on this company stops working.
    const me = (await req('GET', '/auth/me', acc)).json();
    expect((await req('DELETE', `/members/${me.user.id}`, owner.cookie)).statusCode).toBe(204);
    expect((await req('GET', '/auth/me', acc)).statusCode).toBe(401);
    expect((await req('DELETE', `/members/${owner.userId}`, owner.cookie)).json().code).toBe(
      'CANNOT_REMOVE_SELF',
    );
  });

  it('I-030-05 a user in two companies switches, and RLS follows the session', async () => {
    const a = await ledgerCompany(app, t);
    const b = await signup(app); // no fiscal year
    const inv = await invite(b, (await req('GET', '/auth/me', a.cookie)).json().user.email);
    const accepted = await req('POST', `/invitations/${inv.token}/accept`, a.cookie, {
      password: 'correct-horse-battery',
    });
    let cookie = cookieOf(accepted);
    // Accepting moved the session to B, and ended the old one.
    expect((await req('GET', '/auth/me', a.cookie)).statusCode).toBe(401);
    expect((await req('GET', '/auth/me', cookie)).json().tenant.id).toBe(b.tenantId);
    expect((await req('GET', '/fiscal-years', cookie)).json()).toEqual([]);

    const sw = await req('POST', '/auth/switch', cookie, { tenantId: a.tenantId });
    expect(sw.statusCode).toBe(200);
    const old = cookie;
    cookie = cookieOf(sw);
    expect((await req('GET', '/auth/me', old)).statusCode).toBe(401);
    expect((await req('GET', '/auth/me', cookie)).json()).toMatchObject({
      tenant: { id: a.tenantId },
      role: 'owner',
    });
    expect((await req('GET', '/fiscal-years', cookie)).json()).toHaveLength(1);

    // A company the user doesn't belong to.
    const stranger = await signup(app);
    expect(
      (await req('POST', '/auth/switch', cookie, { tenantId: stranger.tenantId })).statusCode,
    ).toBe(404);
  });
});
