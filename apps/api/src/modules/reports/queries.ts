import { sql } from 'drizzle-orm';
import {
  buildTrialBalance,
  runningBalance,
  splitBalance,
  Money,
  type GeneralLedger,
  type JournalListing,
  type TrialBalance,
  type TrialBalanceInput,
} from '@compta/domain';
import type { Tx } from '../../db/withTenant.js';

export interface Range {
  from: string;
  to: string;
}

const rows = async <T>(tx: Tx, query: ReturnType<typeof sql>) =>
  (await tx.execute(query)).rows as unknown as T[];

/**
 * Start of the fiscal year containing `date`, or `date` itself when no year covers it.
 * Income and expense accounts (classes 6 and 7) start each year from zero, so their opening
 * balance only counts movements since this date; balance sheet accounts count everything before.
 */
async function yearStart(tx: Tx, date: string): Promise<string> {
  const [row] = await rows<{ start: string }>(
    tx,
    sql`select start_date as start from fiscal_years where ${date}::date between start_date and end_date limit 1`,
  );
  return row?.start ?? date;
}

/** Balance générale over posted entries only. */
export async function trialBalance(tx: Tx, { from, to }: Range): Promise<TrialBalance> {
  const start = await yearStart(tx, from);
  const data = await rows<TrialBalanceInput>(
    tx,
    sql`
      select a.id as "accountId", a.code, a.label,
        coalesce(sum(l.debit - l.credit) filter (
          where e.entry_date < ${from}::date
            and (left(a.code, 1) not in ('6', '7') or e.entry_date >= ${start}::date)
        ), 0)::numeric(18,3)::text as opening,
        coalesce(sum(l.debit) filter (where e.entry_date >= ${from}::date), 0)::numeric(18,3)::text as debit,
        coalesce(sum(l.credit) filter (where e.entry_date >= ${from}::date), 0)::numeric(18,3)::text as credit
      from entry_lines l
      join journal_entries e on e.id = l.entry_id and e.status = 'posted'
      join accounts a on a.id = l.account_id
      where e.entry_date <= ${to}::date
      group by a.id, a.code, a.label`,
  );
  return buildTrialBalance(data, { from, to });
}

/**
 * Grand livre of one account. A summary account (e.g. 411) includes its sub-accounts,
 * so the ledger of 411 shows 4111, 4112… together with each line's account code.
 */
export async function generalLedger(
  tx: Tx,
  accountId: string,
  { from, to }: Range,
): Promise<GeneralLedger | null> {
  const [account] = await rows<{ id: string; code: string; label: string; isPostable: boolean }>(
    tx,
    sql`select id, code, label, is_postable as "isPostable" from accounts where id = ${accountId}`,
  );
  if (!account) return null;
  const start = await yearStart(tx, from);
  const resets = account.code.startsWith('6') || account.code.startsWith('7');
  const scope = sql`a.code like ${account.code + '%'}`;

  const [opening] = await rows<{ opening: string }>(
    tx,
    sql`
      select coalesce(sum(l.debit - l.credit), 0)::numeric(18,3)::text as opening
      from entry_lines l
      join journal_entries e on e.id = l.entry_id and e.status = 'posted'
      join accounts a on a.id = l.account_id
      where ${scope} and e.entry_date < ${from}::date
        ${resets ? sql`and e.entry_date >= ${start}::date` : sql``}`,
  );

  const lines = await rows<{
    entryId: string;
    number: string;
    date: string;
    journalCode: string;
    accountCode: string;
    label: string;
    debit: string;
    credit: string;
  }>(
    tx,
    sql`
      select e.id as "entryId", e.number, e.entry_date::text as date, j.code as "journalCode",
        a.code as "accountCode", coalesce(nullif(l.label, ''), e.label) as label,
        l.debit::text as debit, l.credit::text as credit
      from entry_lines l
      join journal_entries e on e.id = l.entry_id and e.status = 'posted'
      join journals j on j.id = e.journal_id
      join accounts a on a.id = l.account_id
      where ${scope} and e.entry_date between ${from}::date and ${to}::date
      order by e.entry_date, j.code, e.sequence, l.position`,
  );

  const sided = lines.map((l) => ({
    ...l,
    debit: Money.fromString(l.debit).isZero() ? null : Money.fromString(l.debit).toString(),
    credit: Money.fromString(l.credit).isZero() ? null : Money.fromString(l.credit).toString(),
  }));
  const withBalance = runningBalance(opening!.opening, sided);
  const totalDebit = Money.sum(
    sided.map((l) => (l.debit ? Money.fromString(l.debit) : Money.zero())),
  );
  const totalCredit = Money.sum(
    sided.map((l) => (l.credit ? Money.fromString(l.credit) : Money.zero())),
  );
  return {
    from,
    to,
    account,
    opening: Money.fromString(opening!.opening).toString(),
    lines: withBalance,
    totalDebit: totalDebit.toString(),
    totalCredit: totalCredit.toString(),
    closing: Money.fromString(opening!.opening).add(totalDebit).sub(totalCredit).toString(),
  };
}

/** Journal listing: posted entries of one journal in number order, with their lines. */
export async function journalListing(
  tx: Tx,
  journalId: string,
  { from, to }: Range,
): Promise<JournalListing | null> {
  const [journal] = await rows<{ id: string; code: string; label: string }>(
    tx,
    sql`select id, code, label from journals where id = ${journalId}`,
  );
  if (!journal) return null;
  const data = await rows<{
    id: string;
    number: string;
    date: string;
    label: string;
    accountCode: string;
    accountLabel: string;
    lineLabel: string | null;
    debit: string;
    credit: string;
  }>(
    tx,
    sql`
      select e.id, e.number, e.entry_date::text as date, e.label,
        a.code as "accountCode", a.label as "accountLabel", l.label as "lineLabel",
        l.debit::text as debit, l.credit::text as credit
      from journal_entries e
      join entry_lines l on l.entry_id = e.id
      join accounts a on a.id = l.account_id
      where e.journal_id = ${journalId} and e.status = 'posted'
        and e.entry_date between ${from}::date and ${to}::date
      order by e.sequence, l.position`,
  );

  const entries: JournalListing['entries'] = [];
  let debit = Money.zero();
  let credit = Money.zero();
  for (const r of data) {
    let entry = entries.at(-1);
    if (entry?.id !== r.id) {
      entry = { id: r.id, number: r.number, date: r.date, label: r.label, lines: [] };
      entries.push(entry);
    }
    const sides = splitBalance(
      Money.fromString(r.debit).sub(Money.fromString(r.credit)).toString(),
    );
    entry.lines.push({
      accountCode: r.accountCode,
      accountLabel: r.accountLabel,
      label: r.lineLabel,
      ...sides,
    });
    debit = debit.add(Money.fromString(r.debit));
    credit = credit.add(Money.fromString(r.credit));
  }
  return {
    from,
    to,
    journal,
    entries,
    totalDebit: debit.toString(),
    totalCredit: credit.toString(),
  };
}
