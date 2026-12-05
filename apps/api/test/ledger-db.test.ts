import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { withTenant } from '../src/db/withTenant.js';
import { entryLines, journalEntries } from '../src/db/schema/index.js';
import { postEntry } from '../src/modules/entries/posting.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { testConfig } from './helpers.js';
import { ledgerCompany } from './ledger-fixtures.js';
import { eq } from 'drizzle-orm';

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

/** Creates a draft with the given lines ([accountCode, debit, credit]) and returns its id. */
async function draft(co: Co, lines: [string, string, string][], date = '2027-01-15') {
  return withTenant(t.db, co.tenantId, async (tx) => {
    const [entry] = await tx
      .insert(journalEntries)
      .values({
        tenantId: co.tenantId,
        journalId: co.journal('OD'),
        entryDate: date,
        label: 'Test',
      })
      .returning();
    await tx.insert(entryLines).values(
      lines.map(([code, debit, credit], i) => ({
        tenantId: co.tenantId,
        entryId: entry!.id,
        position: i,
        accountId: co.account(code),
        debit,
        credit,
      })),
    );
    return entry!.id;
  });
}
const post = (co: Co, id: string) =>
  withTenant(t.db, co.tenantId, (tx) => postEntry(tx, id, co.userId));
const causeOf = (p: Promise<unknown>) =>
  p.then(
    () => 'ok',
    (e: { cause?: { message?: string }; message?: string }) =>
      e.cause?.message ?? e.message ?? String(e),
  );

describe('ledger database invariants', () => {
  it('I-014-01 rejects posting an unbalanced entry (at commit)', async () => {
    const co = await ledgerCompany(app, t);
    const id = await draft(co, [
      ['606', '100', '0'],
      ['4011', '0', '99.999'],
    ]);
    expect(await causeOf(post(co, id))).toMatch(/not balanced/);
  });

  it('I-014-02/03 posted lines and entries cannot be changed or deleted', async () => {
    const co = await ledgerCompany(app, t);
    const id = await draft(co, [
      ['606', '100', '0'],
      ['4011', '0', '100'],
    ]);
    expect(await post(co, id)).toBe('OD-2027-0001');
    const update = withTenant(t.db, co.tenantId, (tx) =>
      tx.update(entryLines).set({ debit: '200' }).where(eq(entryLines.entryId, id)),
    );
    expect(await causeOf(update)).toMatch(/cannot be changed/);
    const del = withTenant(t.db, co.tenantId, (tx) =>
      tx.delete(journalEntries).where(eq(journalEntries.id, id)),
    );
    expect(await causeOf(del)).toMatch(/cannot be changed or deleted/);
    const relabel = withTenant(t.db, co.tenantId, (tx) =>
      tx.update(journalEntries).set({ label: 'Autre' }).where(eq(journalEntries.id, id)),
    );
    expect(await causeOf(relabel)).toMatch(/reverse it instead/);
  });

  it('I-014-04 a line with both a debit and a credit is refused', async () => {
    const co = await ledgerCompany(app, t);
    expect(
      await causeOf(
        draft(co, [
          ['606', '10', '10'],
          ['4011', '0', '0'],
        ]),
      ),
    ).toMatch(/entry_lines_one_side/);
  });

  it('I-014-05 concurrent posts get consecutive numbers with no gaps or duplicates', async () => {
    const co = await ledgerCompany(app, t);
    const ids = await Promise.all(
      Array.from({ length: 8 }, () =>
        draft(co, [
          ['606', '10', '0'],
          ['4011', '0', '10'],
        ]),
      ),
    );
    const numbers = await Promise.all(ids.map((id) => post(co, id)));
    expect([...numbers].sort()).toEqual(
      Array.from({ length: 8 }, (_, i) => `OD-2027-${String(i + 1).padStart(4, '0')}`),
    );
  });

  it('I-014-06 posting into a locked period or outside any fiscal year is refused', async () => {
    const co = await ledgerCompany(app, t);
    await t.pool.query(`update periods set status = 'locked' where tenant_id = $1 and month = 3`, [
      co.tenantId,
    ]);
    const locked = await draft(
      co,
      [
        ['606', '10', '0'],
        ['4011', '0', '10'],
      ],
      '2027-03-10',
    );
    expect(await causeOf(post(co, locked))).toMatch(
      /period of 2027-03-10 is locked|Cette période est clôturée/,
    );
    const outside = await draft(
      co,
      [
        ['606', '10', '0'],
        ['4011', '0', '10'],
      ],
      '2031-01-10',
    );
    expect(await causeOf(post(co, outside))).toMatch(
      /Aucun exercice ouvert ne couvre le 10\/01\/2031/,
    );
  });

  it('I-014-07 very large amounts round-trip exactly', async () => {
    const co = await ledgerCompany(app, t);
    const id = await draft(co, [
      ['606', '999999999999999.999', '0'],
      ['4011', '0', '999999999999999.999'],
    ]);
    await post(co, id);
    const { rows } = await t.pool.query(
      `select debit from entry_lines where entry_id = $1 order by position`,
      [id],
    );
    expect(rows[0].debit).toBe('999999999999999.999');
  });

  it('lines must use a postable account of the same company', async () => {
    const co = await ledgerCompany(app, t);
    expect(
      await causeOf(
        draft(co, [
          ['41', '10', '0'],
          ['4011', '0', '10'],
        ]),
      ),
    ).toMatch(/postable account/);
  });

  it('sign-up seeds the five standard journals', async () => {
    const co = await ledgerCompany(app, t);
    for (const code of ['VT', 'AC', 'BQ', 'CA', 'OD']) expect(co.journal(code)).toBeTruthy();
  });
});

describe('accounts with entry lines', () => {
  it('cannot get sub-accounts or be archived', async () => {
    const co = await ledgerCompany(app, t);
    const id = await draft(co, [
      ['606', '10', '0'],
      ['4011', '0', '10'],
    ]);
    expect(id).toBeTruthy();
    const sub = await app.inject({
      method: 'POST',
      url: '/accounts',
      headers: { cookie: co.cookie },
      payload: { parentId: co.account('606'), code: '6061', label: 'Fournitures' },
    });
    expect(sub.statusCode).toBe(409);
    expect(sub.json().code).toBe('ACCOUNT_HAS_LINES');
    const archive = await app.inject({
      method: 'PATCH',
      url: `/accounts/${co.account('606')}`,
      headers: { cookie: co.cookie },
      payload: { archived: true },
    });
    expect(archive.json().code).toBe('ACCOUNT_HAS_LINES');
  });
});
