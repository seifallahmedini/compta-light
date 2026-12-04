import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Account } from '@compta/domain';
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

async function listAccounts(cookie: string): Promise<Account[]> {
  const res = await app.inject({ method: 'GET', url: '/accounts', headers: { cookie } });
  expect(res.statusCode).toBe(200);
  return res.json();
}
const byCode = (list: Account[], code: string) => list.find((a) => a.code === code)!;

describe('accounts API', () => {
  it('I-011-01 lists the chart in code order with parents and roles', async () => {
    const s = await signup(app);
    const list = await listAccounts(s.cookie);
    expect(list).toHaveLength(601);
    const codes = list.map((a) => a.code);
    expect(codes).toEqual([...codes].sort());
    expect(byCode(list, '4111')).toMatchObject({ isPostable: true, role: 'CLIENTS' });
    expect(byCode(list, '4111').parentId).toBe(byCode(list, '411').id);
  });

  it('I-011-02 creates a sub-account; a postable parent becomes a heading', async () => {
    const s = await signup(app);
    const parent = byCode(await listAccounts(s.cookie), '6061'.slice(0, 3)); // 606
    const res = await app.inject({
      method: 'POST',
      url: '/accounts',
      headers: { cookie: s.cookie },
      payload: { parentId: parent.id, code: '6061', label: 'Fournitures de bureau' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ code: '6061', isPostable: true, parentId: parent.id });
    const after = await listAccounts(s.cookie);
    expect(byCode(after, '606').isPostable).toBe(false);
  });

  it('refuses a code that does not extend the parent, and a duplicate', async () => {
    const s = await signup(app);
    const list = await listAccounts(s.cookie);
    const post = (payload: object) =>
      app.inject({ method: 'POST', url: '/accounts', headers: { cookie: s.cookie }, payload });
    const bad = await post({ parentId: byCode(list, '606').id, code: '6071', label: 'Erreur' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe('INVALID_ACCOUNT_CODE');
    const dup = await post({ parentId: byCode(list, '411').id, code: '4111', label: 'Doublon' });
    expect(dup.statusCode).toBe(409);
  });

  it('a sub-account of a system account takes over its role', async () => {
    const s = await signup(app);
    const list = await listAccounts(s.cookie);
    const res = await app.inject({
      method: 'POST',
      url: '/accounts',
      headers: { cookie: s.cookie },
      payload: { parentId: byCode(list, '5321').id, code: '53211', label: 'BIAT' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ code: '53211', role: 'BANK_DEFAULT' });
    const after = await listAccounts(s.cookie);
    expect(byCode(after, '5321')).toMatchObject({ isPostable: false, role: null });
    expect(byCode(after, '53211')).toMatchObject({ isPostable: true, role: 'BANK_DEFAULT' });
  });

  it('I-011-03 search is done on the client; the list carries code and label', async () => {
    const s = await signup(app);
    const list = await listAccounts(s.cookie);
    expect(
      list.filter((a) => a.label.toLowerCase().includes('tva collectée')).map((a) => a.code),
    ).toEqual(['43671', '436711', '436712']);
  });

  it('I-011-04 refuses to archive an account used by the application, allows a free one', async () => {
    const s = await signup(app);
    const list = await listAccounts(s.cookie);
    const patch = (id: string, payload: object) =>
      app.inject({
        method: 'PATCH',
        url: `/accounts/${id}`,
        headers: { cookie: s.cookie },
        payload,
      });
    const used = await patch(byCode(list, '4111').id, { archived: true });
    expect(used.statusCode).toBe(409);
    expect(used.json().code).toBe('ACCOUNT_IN_USE');
    expect((await patch(byCode(list, '4117').id, { archived: true })).statusCode).toBe(204);
    expect(
      (await patch(byCode(list, '4117').id, { label: 'Retenues de garantie clients' })).statusCode,
    ).toBe(204);
    const after = byCode(await listAccounts(s.cookie), '4117');
    expect(after).toMatchObject({ isArchived: true, label: 'Retenues de garantie clients' });
  });

  it('I-011-05 remapping a system account to a heading account is refused', async () => {
    const s = await signup(app);
    const list = await listAccounts(s.cookie);
    const put = (accountId: string) =>
      app.inject({
        method: 'PUT',
        url: '/settings/system-accounts',
        headers: { cookie: s.cookie },
        payload: { role: 'TVA_COLLECTED', accountId },
      });
    const bad = await put(byCode(list, '43671').id);
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe('SYSTEM_ACCOUNT_NOT_POSTABLE');
    expect((await put(byCode(list, '436712').id)).statusCode).toBe(204);
    const res = await app.inject({
      method: 'GET',
      url: '/settings/system-accounts',
      headers: { cookie: s.cookie },
    });
    expect(res.json().find((r: { role: string }) => r.role === 'TVA_COLLECTED').code).toBe(
      '436712',
    );
  });

  it('keeps companies apart', async () => {
    const a = await signup(app);
    const b = await signup(app);
    const accountOfB = byCode(await listAccounts(b.cookie), '4117');
    const res = await app.inject({
      method: 'PATCH',
      url: `/accounts/${accountOfB.id}`,
      headers: { cookie: a.cookie },
      payload: { label: 'Piraté' },
    });
    expect(res.statusCode).toBe(404);
  });
});
