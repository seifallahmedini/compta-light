import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import type { Entry } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { fiscalYears, periods } from '../src/db/schema/index.js';
import { withTenant } from '../src/db/withTenant.js';
import { monthTaxSummary, saveTaxSummary } from '../src/modules/tax/summary.js';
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
const run = <T>(co: Co, fn: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(t.db, co.tenantId, fn);

let ref = 0;
async function quick(
  co: Co,
  body: {
    kind: 'sale' | 'purchase';
    date: string;
    account: string;
    ht: string;
    tax: string;
    partnerId?: string;
    rsCode?: string;
  },
  post = true,
): Promise<Entry> {
  const res = await call(co, 'POST', '/entries/quick', {
    kind: body.kind,
    date: body.date,
    reference: `F-${++ref}`,
    partnerId: body.partnerId,
    lines: [{ accountId: co.account(body.account), ht: body.ht, taxCode: body.tax }],
    stamp: body.kind === 'sale' ? '1' : null,
    rsCode: body.rsCode,
  });
  if (res.statusCode !== 201) throw new Error(res.body);
  const draft: Entry = res.json();
  if (!post) return draft;
  return (await call(co, 'POST', `/entries/${draft.id}/post`)).json();
}

async function periodOf(co: Co, month: number) {
  const [p] = await t.db
    .select({ id: periods.id })
    .from(periods)
    .innerJoin(fiscalYears, eq(fiscalYears.id, periods.fiscalYearId))
    .where(
      and(eq(periods.tenantId, co.tenantId), eq(fiscalYears.year, 2027), eq(periods.month, month)),
    );
  return p!.id;
}

describe('monthly TVA / RS summary', () => {
  it('I-028-01 builds the summary from posted entries and carries the credit forward', async () => {
    const co = await ledgerCompany(app, t);
    const amri = (
      await call(co, 'POST', '/partners', {
        kind: 'supplier',
        name: 'Cabinet Amri',
        matriculeFiscal: '1234567A/A/P/000',
      })
    ).json();

    await quick(co, { kind: 'sale', date: '2027-03-02', account: '705', ht: '2000', tax: 'TVA19' });
    await quick(co, { kind: 'sale', date: '2027-03-05', account: '705', ht: '15000', tax: 'EXO' });
    await quick(co, {
      kind: 'purchase',
      date: '2027-03-08',
      account: '622',
      ht: '1000',
      tax: 'TVA19',
      partnerId: amri.id,
      rsCode: 'RS_HON_3',
    });
    await quick(co, {
      kind: 'purchase',
      date: '2027-03-12',
      account: '2282',
      ht: '3000',
      tax: 'TVA19',
    });
    // Cancelled within the month: no effect.
    const wrong = await quick(co, {
      kind: 'sale',
      date: '2027-03-15',
      account: '705',
      ht: '500',
      tax: 'TVA19',
    });
    const rev = await call(co, 'POST', `/entries/${wrong.id}/reverse`, { date: '2027-03-20' });
    expect(rev.statusCode).toBe(201);
    // A draft (not counted) and next month's invoice (not in March).
    await quick(
      co,
      { kind: 'sale', date: '2027-03-25', account: '705', ht: '100', tax: 'TVA19' },
      false,
    );
    await quick(co, { kind: 'sale', date: '2027-04-05', account: '705', ht: '4000', tax: 'TVA19' });

    const march = await run(co, (tx) => monthTaxSummary(tx, '2027-03'));
    expect(march).toEqual({
      summary: {
        month: '2027-03',
        from: '2027-03-01',
        to: '2027-03-31',
        tva: {
          collected: [
            {
              code: 'TVA19',
              label: expect.any(String),
              rateBp: 1900,
              base: '2000.000',
              tax: '380.000',
            },
            { code: 'EXO', label: expect.any(String), rateBp: 0, base: '15000.000', tax: '0.000' },
          ],
          collectedTotal: '380.000',
          deductible: [
            {
              code: 'TVA19',
              label: expect.any(String),
              rateBp: 1900,
              base: '1000.000',
              tax: '190.000',
            },
          ],
          deductibleFixedAssets: [
            {
              code: 'TVA19',
              label: expect.any(String),
              rateBp: 1900,
              base: '3000.000',
              tax: '570.000',
            },
          ],
          deductibleTotal: '760.000',
          previousCredit: '0.000',
          net: '-380.000',
          due: '0.000',
          newCredit: '380.000',
        },
        withholding: {
          withheld: [
            {
              code: 'RS_HON_3',
              label: expect.any(String),
              rateBp: 300,
              base: '1190.000',
              amount: '35.700',
              partners: [
                {
                  partnerId: amri.id,
                  name: 'Cabinet Amri',
                  mf: '1234567AAP000',
                  base: '1190.000',
                  amount: '35.700',
                },
              ],
            },
          ],
          withheldTotal: '35.700',
          suffered: [],
          sufferedTotal: '0.000',
        },
        stampDuty: '2.000',
        warnings: [],
      },
      previousCreditMonth: null,
      draftCount: 1,
      period: { id: expect.any(String), status: 'open', lockedAt: null, lockedBy: null },
    });

    // Lock March: the summary is stored and April uses its credit.
    const ids = { tenantId: co.tenantId, userId: co.userId };
    const marchPeriod = { id: await periodOf(co, 3), month: '2027-03' };
    await run(co, (tx) => saveTaxSummary(tx, ids, marchPeriod));
    await run(co, (tx) => saveTaxSummary(tx, ids, marchPeriod)); // idempotent

    const april = await run(co, (tx) => monthTaxSummary(tx, '2027-04'));
    expect(april.previousCreditMonth).toBe('2027-03');
    expect(april.summary.tva).toMatchObject({
      collectedTotal: '760.000',
      previousCredit: '380.000',
      due: '380.000',
      newCredit: '0.000',
    });

    // A stored month returns what was stored, even if a late entry is posted.
    await quick(co, { kind: 'sale', date: '2027-03-30', account: '705', ht: '100', tax: 'TVA19' });
    const stored = await run(co, (tx) => monthTaxSummary(tx, '2027-03'));
    expect(stored.summary.tva.collectedTotal).toBe('380.000');
  });

  it('keeps each company’s summaries apart and refuses edits to a stored one', async () => {
    const a = await ledgerCompany(app, t);
    const b = await ledgerCompany(app, t);
    await quick(a, { kind: 'sale', date: '2027-05-03', account: '705', ht: '1000', tax: 'TVA19' });
    const mayA = await periodOf(a, 5);
    await run(a, (tx) =>
      saveTaxSummary(
        tx,
        { tenantId: a.tenantId, userId: a.userId },
        { id: mayA, month: '2027-05' },
      ),
    );

    const seenByB = await run(b, (tx) => monthTaxSummary(tx, '2027-06'));
    expect(seenByB.previousCreditMonth).toBeNull();
    expect(seenByB.summary.tva.collected).toEqual([]);

    const err = await run(a, (tx) =>
      tx.execute(sql`update tax_summaries set data = '{}'::jsonb`).catch((e: Error) => e),
    );
    expect(String((err as Error & { cause?: Error }).cause?.message ?? err)).toMatch(
      /permission denied/,
    );
  });
});
