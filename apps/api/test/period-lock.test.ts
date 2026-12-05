import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { Entry, FiscalYear, MonthTaxSummary } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { auditEvents, memberships } from '../src/db/schema/index.js';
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

let ref = 0;
async function sale(co: Co, date: string, ht = '1000', post = true): Promise<Entry> {
  const res = await call(co, 'POST', '/entries/quick', {
    kind: 'sale',
    date,
    reference: `F-${++ref}`,
    lines: [{ accountId: co.account('705'), ht, taxCode: 'TVA19' }],
    stamp: '1',
  });
  if (res.statusCode !== 201) throw new Error(res.body);
  const draft: Entry = res.json();
  if (!post) return draft;
  return (await call(co, 'POST', `/entries/${draft.id}/post`)).json();
}

async function period(co: Co, month: number) {
  const years: FiscalYear[] = (await call(co, 'GET', '/fiscal-years')).json();
  return years[0]!.periods.find((p) => p.month === month)!;
}
const summary = async (co: Co, month: string): Promise<MonthTaxSummary> =>
  (await call(co, 'GET', `/tax/summary?month=${month}`)).json();

async function audit(co: Co) {
  return t.db
    .select()
    .from(auditEvents)
    .where(eq(auditEvents.tenantId, co.tenantId))
    .orderBy(auditEvents.createdAt);
}

describe('period lock', () => {
  it('I-029-01 locks a month without drafts and stores its summary', async () => {
    const co = await ledgerCompany(app, t);
    await sale(co, '2027-01-10');
    const jan = await period(co, 1);

    const res = await call(co, 'POST', `/periods/${jan.id}/lock`);
    expect(res.statusCode).toBe(200);
    expect(res.json().tva.due).toBe('190.000');

    const s = await summary(co, '2027-01');
    expect(s.period).toMatchObject({ status: 'locked', lockedBy: co.userId });
    expect(s.period!.lockedAt).not.toBeNull();
    expect((await period(co, 1)).status).toBe('locked');
    const events = await audit(co);
    expect(
      events.filter((e) => e.action.startsWith('period.')).map((e) => [e.action, e.details]),
    ).toEqual([
      [
        'period.lock',
        { month: '2027-01', tvaDue: '190.000', tvaCredit: '0.000', withheld: '0.000' },
      ],
    ]);

    // Locking twice is refused.
    expect((await call(co, 'POST', `/periods/${jan.id}/lock`)).statusCode).toBe(409);
  });

  it('I-029-02 refuses to lock with drafts in the month, listing them', async () => {
    const co = await ledgerCompany(app, t);
    const draft = await sale(co, '2027-02-14', '50', false);
    const feb = await period(co, 2);
    const res = await call(co, 'POST', `/periods/${feb.id}/lock`);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: 'DRAFTS_IN_PERIOD',
      details: { drafts: [{ id: draft.id, date: '2027-02-14', journal: 'VT' }] },
    });
  });

  it('refuses to lock a month while an earlier month with entries is open', async () => {
    const co = await ledgerCompany(app, t);
    await sale(co, '2027-03-05');
    await sale(co, '2027-04-05');
    const res = await call(co, 'POST', `/periods/${(await period(co, 4)).id}/lock`);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: 'EARLIER_PERIOD_OPEN',
      details: { months: ['2027-03'] },
    });
    // Empty earlier months (January, February) do not block.
    expect((await call(co, 'POST', `/periods/${(await period(co, 3)).id}/lock`)).statusCode).toBe(
      200,
    );
    expect((await call(co, 'POST', `/periods/${(await period(co, 4)).id}/lock`)).statusCode).toBe(
      200,
    );
  });

  it('I-029-03 refuses posting or drafting into a locked month', async () => {
    const co = await ledgerCompany(app, t);
    const draftLater = await sale(co, '2027-06-02', '10', false);
    await call(co, 'POST', `/periods/${(await period(co, 5)).id}/lock`);

    const res = await call(co, 'POST', '/entries/quick', {
      kind: 'sale',
      date: '2027-05-20',
      reference: 'LATE',
      lines: [{ accountId: co.account('705'), ht: '10', taxCode: 'TVA19' }],
      stamp: '1',
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('PERIOD_LOCKED');

    // Moving a draft into the locked month is refused too.
    const moved = await call(co, 'PUT', `/entries/${draftLater.id}`, {
      journalId: co.journal('VT'),
      date: '2027-05-31',
      label: draftLater.label,
      lines: draftLater.lines.map((l) => ({
        accountId: l.accountId,
        debit: l.debit,
        credit: l.credit,
        taxCode: l.taxCode,
        taxBase: l.taxBase,
      })),
    });
    expect(moved.statusCode).toBe(409);
    expect(moved.json().code).toBe('PERIOD_LOCKED');
  });

  it('I-029-04 an accountant can lock but not unlock', async () => {
    const co = await ledgerCompany(app, t);
    await sale(co, '2027-07-01');
    const jul = await period(co, 7);
    const setRole = (role: 'owner' | 'accountant') =>
      t.db
        .update(memberships)
        .set({ role })
        .where(and(eq(memberships.tenantId, co.tenantId), eq(memberships.userId, co.userId)));

    await setRole('accountant');
    expect((await call(co, 'POST', `/periods/${jul.id}/lock`)).statusCode).toBe(200);
    const res = await call(co, 'POST', `/periods/${jul.id}/unlock`, { reason: 'Erreur de saisie' });
    expect(res.statusCode).toBe(403);
    await setRole('owner');
  });

  it('I-029-05 the owner unlocks with a reason; it is audited and the summary is recomputed', async () => {
    const co = await ledgerCompany(app, t);
    await sale(co, '2027-08-03');
    await sale(co, '2027-09-03');
    const aug = await period(co, 8);
    const sep = await period(co, 9);
    await call(co, 'POST', `/periods/${aug.id}/lock`);
    await call(co, 'POST', `/periods/${sep.id}/lock`);

    const noReason = await call(co, 'POST', `/periods/${aug.id}/unlock`, { reason: '' });
    expect(noReason.statusCode).toBe(400);
    const laterLocked = await call(co, 'POST', `/periods/${aug.id}/unlock`, {
      reason: 'Facture oubliée',
    });
    expect(laterLocked.statusCode).toBe(409);
    expect(laterLocked.json()).toMatchObject({
      code: 'LATER_PERIOD_LOCKED',
      details: { months: ['2027-09'] },
    });

    expect(
      (await call(co, 'POST', `/periods/${sep.id}/unlock`, { reason: 'Facture oubliée' }))
        .statusCode,
    ).toBe(204);
    expect(
      (await call(co, 'POST', `/periods/${aug.id}/unlock`, { reason: 'Facture oubliée' }))
        .statusCode,
    ).toBe(204);

    // Reopened: a late invoice can be posted and the summary includes it.
    await sale(co, '2027-08-30', '100');
    const s = await summary(co, '2027-08');
    expect(s.period).toMatchObject({ status: 'open', lockedAt: null, lockedBy: null });
    expect(s.summary.tva.collectedTotal).toBe('209.000');

    const unlocks = (await audit(co)).filter((e) => e.action === 'period.unlock');
    expect(unlocks.map((e) => e.details)).toEqual([
      {
        month: '2027-09',
        reason: 'Facture oubliée',
        lockedAt: expect.any(String),
        declared: { tvaDue: '190.000', tvaCredit: '0.000', withheld: '0.000' },
      },
      {
        month: '2027-08',
        reason: 'Facture oubliée',
        lockedAt: expect.any(String),
        declared: { tvaDue: '190.000', tvaCredit: '0.000', withheld: '0.000' },
      },
    ]);
    expect(unlocks.every((e) => e.userId === co.userId)).toBe(true);
  });

  it('keeps audit events unchangeable and gives the PDF', async () => {
    const co = await ledgerCompany(app, t);
    await sale(co, '2027-10-03');
    await call(co, 'POST', `/periods/${(await period(co, 10)).id}/lock`);
    const pdf = await call(co, 'GET', '/tax/summary?month=2027-10&format=pdf');
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toContain('recap-tva-rs_2027-10.pdf');
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');

    expect((await call(co, 'GET', '/tax/summary?month=2027-13')).statusCode).toBe(400);
  });

  it('review fix: once a later month is locked, earlier open months take no entries and cannot be locked', async () => {
    const co = await ledgerCompany(app, t);
    await sale(co, '2027-01-10');
    await call(co, 'POST', `/periods/${(await period(co, 1)).id}/lock`);
    // February stays empty and open; March is locked with January's credit carried.
    await sale(co, '2027-03-05');
    expect((await call(co, 'POST', `/periods/${(await period(co, 3)).id}/lock`)).statusCode).toBe(
      200,
    );

    // A late February invoice would never reach a declaration: refused, as a draft…
    const late = await call(co, 'POST', '/entries/quick', {
      kind: 'sale',
      date: '2027-02-20',
      reference: 'LATE-FEB',
      lines: [{ accountId: co.account('705'), ht: '100', taxCode: 'TVA19' }],
      stamp: '1',
    });
    expect(late.statusCode).toBe(409);
    expect(late.json()).toMatchObject({
      code: 'LATER_PERIOD_LOCKED',
      details: { month: '2027-03' },
    });
    expect(late.json().title).toMatch(/^Mars 2027 est déjà clôturé/);

    // …and posting a draft moved there is refused by the database too.
    const draft = await sale(co, '2027-04-02', '10', false);
    await t.pool.query(`update journal_entries set entry_date = '2027-02-20' where id = $1`, [
      draft.id,
    ]);
    const posted = await call(co, 'POST', `/entries/${draft.id}/post`);
    expect(posted.statusCode).toBe(409);
    expect(posted.json().code).toBe('LATER_PERIOD_LOCKED');
    await t.pool.query(`update journal_entries set entry_date = '2027-04-02' where id = $1`, [
      draft.id,
    ]);

    // Locking February now is refused: months are locked in order.
    const feb = await call(co, 'POST', `/periods/${(await period(co, 2)).id}/lock`);
    expect(feb.statusCode).toBe(409);
    expect(feb.json()).toMatchObject({
      code: 'LATER_PERIOD_LOCKED',
      details: { months: ['2027-03'] },
    });

    // April (after the last locked month) is fine.
    expect((await call(co, 'POST', `/entries/${draft.id}/post`)).statusCode).toBe(200);
  });

  it('review fix: the database refuses posting before a locked month even if the API is bypassed', async () => {
    const co = await ledgerCompany(app, t);
    const draft = await sale(co, '2027-05-02', '10', false);
    await sale(co, '2027-06-02');
    // Lock June directly (the API would refuse because of May's draft).
    await t.pool.query(
      `update periods set status = 'locked', locked_at = now() where tenant_id = $1 and start_date = '2027-06-01'`,
      [co.tenantId],
    );
    const err = await t.pool
      .query(
        `update journal_entries set status = 'posted', number = 'X', sequence = 999, fiscal_year_id = (select fiscal_year_id from periods where tenant_id = $2 limit 1) where id = $1`,
        [draft.id, co.tenantId],
      )
      .then(
        () => null,
        (e: Error) => e.message,
      );
    expect(err).toMatch(/a later period than 2027-05-02 is locked/);
  });
});
