import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Entry, EntrySummary } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { testConfig } from './helpers.js';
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

type Co = Awaited<ReturnType<typeof ledgerCompany>>;
const call = (co: Co, method: string, url: string, payload?: object) =>
  app.inject({ method: method as 'GET', url, headers: { cookie: co.cookie }, payload });

const purchase = (co: Co, overrides: object = {}) => ({
  journalId: co.journal('AC'),
  date: '2027-01-15',
  label: 'Fournitures de bureau',
  lines: [
    { accountId: co.account('606'), debit: '500', credit: null },
    { accountId: co.account('43666'), debit: '95', credit: null },
    { accountId: co.account('4011'), debit: null, credit: '595', label: 'Papeterie du Lac' },
  ],
  ...overrides,
});

describe('entries API', () => {
  it('I-015-01 creates a draft without a number', async () => {
    const co = await ledgerCompany(app, t);
    const res = await call(co, 'POST', '/entries', purchase(co));
    expect(res.statusCode).toBe(201);
    const entry: Entry = res.json();
    expect(entry).toMatchObject({
      status: 'draft',
      number: null,
      totalDebit: '595.000',
      totalCredit: '595.000',
    });
    expect(entry.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
      ['606', '500.000', null],
      ['43666', '95.000', null],
      ['4011', null, '595.000'],
    ]);
  });

  it('a draft may be unbalanced, but not have a line on both sides', async () => {
    const co = await ledgerCompany(app, t);
    const unbalanced = await call(co, 'POST', '/entries', {
      ...purchase(co),
      lines: [{ accountId: co.account('606'), debit: '500', credit: null }],
    });
    expect(unbalanced.statusCode).toBe(201);
    const both = await call(co, 'POST', '/entries', {
      ...purchase(co),
      lines: [{ accountId: co.account('606'), debit: '5', credit: '5' }],
    });
    expect(both.statusCode).toBe(400);
    expect(both.json().code).toBe('LINE_BOTH_SIDES');
  });

  it('refuses a group account (not postable) with the line number', async () => {
    const co = await ledgerCompany(app, t);
    const res = await call(co, 'POST', '/entries', {
      ...purchase(co),
      lines: [
        { accountId: co.account('606'), debit: '5', credit: null },
        { accountId: co.account('401'), debit: null, credit: '5' },
      ],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      code: 'ACCOUNT_NOT_POSTABLE',
      title: 'Ligne 2 : le compte 401 est un compte de regroupement, choisissez un sous-compte',
    });
  });

  it('I-015-02 edits a draft', async () => {
    const co = await ledgerCompany(app, t);
    const created: Entry = (await call(co, 'POST', '/entries', purchase(co))).json();
    const res = await call(
      co,
      'PUT',
      `/entries/${created.id}`,
      purchase(co, { label: 'Fournitures (corrigé)' }),
    );
    expect(res.statusCode).toBe(200);
    expect(res.json().label).toBe('Fournitures (corrigé)');
  });

  it('I-015-03 posting assigns the next number of the journal', async () => {
    const co = await ledgerCompany(app, t);
    const a: Entry = (await call(co, 'POST', '/entries', purchase(co))).json();
    const b: Entry = (await call(co, 'POST', '/entries', purchase(co))).json();
    const postedA = await call(co, 'POST', `/entries/${a.id}/post`);
    expect(postedA.statusCode).toBe(200);
    expect(postedA.json()).toMatchObject({ status: 'posted', number: 'AC-2027-0001' });
    expect(postedA.json().postedAt).toBeTruthy();
    expect((await call(co, 'POST', `/entries/${b.id}/post`)).json().number).toBe('AC-2027-0002');
  });

  it('refuses to post an invalid entry and lists every reason', async () => {
    const co = await ledgerCompany(app, t);
    const created: Entry = (
      await call(co, 'POST', '/entries', {
        ...purchase(co),
        label: '',
        lines: [{ accountId: co.account('606'), debit: '500', credit: null }],
      })
    ).json();
    const res = await call(co, 'POST', `/entries/${created.id}/post`);
    expect(res.statusCode).toBe(422);
    expect(res.json().details.errors.map((e: { code: string }) => e.code)).toEqual(
      expect.arrayContaining(['LABEL_REQUIRED', 'TOO_FEW_LINES', 'UNBALANCED']),
    );
  });

  it('I-015-04 a posted entry cannot be edited or deleted', async () => {
    const co = await ledgerCompany(app, t);
    const created: Entry = (await call(co, 'POST', '/entries', purchase(co))).json();
    await call(co, 'POST', `/entries/${created.id}/post`);
    expect((await call(co, 'PUT', `/entries/${created.id}`, purchase(co))).json().code).toBe(
      'ENTRY_POSTED',
    );
    expect((await call(co, 'DELETE', `/entries/${created.id}`)).statusCode).toBe(409);
    const draft: Entry = (await call(co, 'POST', '/entries', purchase(co))).json();
    expect((await call(co, 'DELETE', `/entries/${draft.id}`)).statusCode).toBe(204);
  });

  it('I-015-05 reversing creates a posted mirror entry linked to the original', async () => {
    const co = await ledgerCompany(app, t);
    const created: Entry = (await call(co, 'POST', '/entries', purchase(co))).json();
    await call(co, 'POST', `/entries/${created.id}/post`);
    const res = await call(co, 'POST', `/entries/${created.id}/reverse`, { date: '2027-01-20' });
    expect(res.statusCode).toBe(201);
    const rev: Entry = res.json();
    expect(rev).toMatchObject({
      status: 'posted',
      number: 'AC-2027-0002',
      reversesEntryId: created.id,
      reversesNumber: 'AC-2027-0001',
      label: 'Extourne de AC-2027-0001 : Fournitures de bureau',
    });
    expect(rev.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
      ['606', null, '500.000'],
      ['43666', null, '95.000'],
      ['4011', '595.000', null],
    ]);
    const original: Entry = (await call(co, 'GET', `/entries/${created.id}`)).json();
    expect(original.reversedByNumber).toBe('AC-2027-0002');
  });

  it('I-015-06 an entry can be reversed only once, and a reversal is not reversed', async () => {
    const co = await ledgerCompany(app, t);
    const created: Entry = (await call(co, 'POST', '/entries', purchase(co))).json();
    await call(co, 'POST', `/entries/${created.id}/post`);
    const rev: Entry = (
      await call(co, 'POST', `/entries/${created.id}/reverse`, { date: '2027-01-20' })
    ).json();
    expect(
      (await call(co, 'POST', `/entries/${created.id}/reverse`, { date: '2027-01-21' })).json()
        .code,
    ).toBe('ALREADY_REVERSED');
    expect(
      (await call(co, 'POST', `/entries/${rev.id}/reverse`, { date: '2027-01-21' })).json().code,
    ).toBe('IS_REVERSAL');
  });

  it('I-015-07 cannot reverse into a locked period, nor save a draft there', async () => {
    const co = await ledgerCompany(app, t);
    const created: Entry = (await call(co, 'POST', '/entries', purchase(co))).json();
    await call(co, 'POST', `/entries/${created.id}/post`);
    await t.pool.query(`update periods set status = 'locked' where tenant_id = $1 and month = 2`, [
      co.tenantId,
    ]);
    const res = await call(co, 'POST', `/entries/${created.id}/reverse`, { date: '2027-02-10' });
    expect(res.statusCode).toBe(422);
    expect(res.json().details.errors[0].code).toBe('PERIOD_LOCKED');
    const draft = await call(co, 'POST', '/entries', purchase(co, { date: '2027-02-10' }));
    expect(draft.json().code).toBe('PERIOD_LOCKED');
  });

  it('I-015-08 filters the list by journal, period, account, status and text', async () => {
    const co = await ledgerCompany(app, t);
    const a: Entry = (await call(co, 'POST', '/entries', purchase(co))).json();
    await call(co, 'POST', `/entries/${a.id}/post`);
    await call(
      co,
      'POST',
      '/entries',
      purchase(co, { journalId: co.journal('OD'), date: '2027-02-03', label: 'Régularisation' }),
    );
    const list = async (qs: string) =>
      ((await call(co, 'GET', `/entries${qs}`)).json() as EntrySummary[]).map((e) => e.label);
    expect(await list('')).toEqual(['Régularisation', 'Fournitures de bureau']);
    expect(await list(`?journalId=${co.journal('AC')}`)).toEqual(['Fournitures de bureau']);
    expect(await list('?from=2027-02-01&to=2027-02-28')).toEqual(['Régularisation']);
    expect(await list('?status=posted')).toEqual(['Fournitures de bureau']);
    expect(await list(`?accountId=${co.account('43666')}`)).toEqual([
      'Régularisation',
      'Fournitures de bureau',
    ]);
    expect(await list('?q=AC-2027')).toEqual(['Fournitures de bureau']);
    expect(await list('?q=regul')).toEqual(['Régularisation']);
    expect(await list('?q=Régul')).toEqual(['Régularisation']);
  });

  it('keeps companies apart', async () => {
    const a = await ledgerCompany(app, t);
    const b = await ledgerCompany(app, t);
    const entry: Entry = (await call(a, 'POST', '/entries', purchase(a))).json();
    expect((await call(b, 'GET', `/entries/${entry.id}`)).statusCode).toBe(404);
    expect((await call(b, 'POST', `/entries/${entry.id}/post`)).statusCode).toBe(404);
    expect(((await call(b, 'GET', '/entries')).json() as unknown[]).length).toBe(0);
  });
});
