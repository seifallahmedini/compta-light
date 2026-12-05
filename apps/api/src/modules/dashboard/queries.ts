import { sql } from 'drizzle-orm';
import { monthlyDeadline, monthRange, type Dashboard } from '@compta/domain';
import type { Tx } from '../../db/withTenant.js';
import { monthTaxSummary } from '../tax/summary.js';

/** Today in Tunis, as YYYY-MM-DD (deadlines are Tunisian calendar days). */
export const tunisToday = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(now);

const rows = async <T>(tx: Tx, query: ReturnType<typeof sql>) =>
  (await tx.execute(query)).rows as T[];

/** Everything the dashboard shows, read in the caller's tenant transaction. */
export async function dashboard(tx: Tx, today: string): Promise<Dashboard> {
  const deadline = monthlyDeadline(today);
  const { from, to } = monthRange(deadline.declaredMonth);

  const [counts] = await rows<{
    hasYear: boolean;
    drafts: number;
    monthDrafts: number;
    teifPending: number;
  }>(
    tx,
    sql`select
      exists (select 1 from fiscal_years where year = ${Number(today.slice(0, 4))}) as "hasYear",
      (select count(*)::int from journal_entries where status = 'draft') as drafts,
      (select count(*)::int from journal_entries
        where status = 'draft' and entry_date between ${from}::date and ${to}::date) as "monthDrafts",
      (select count(*)::int from imports where kind = 'teif' and entry_id is null) as "teifPending"`,
  );

  const bankAccounts = await rows<{ id: string; label: string; unmatched: number }>(
    tx,
    sql`select b.id, b.name as label,
        (select count(*)::int from bank_lines l where l.bank_account_id = b.id and l.status = 'unmatched') as unmatched
      from bank_accounts b order by b.name`,
  );

  const [period] = await rows<{ status: 'open' | 'locked' }>(
    tx,
    sql`select status from periods where start_date = ${from}::date`,
  );
  // Same rule as locking: earlier open months that hold entries are declared first.
  const earlier = await rows<{ month: string }>(
    tx,
    sql`select to_char(p.start_date, 'YYYY-MM') as month from periods p
      where p.start_date < ${from}::date and p.status = 'open'
        and exists (select 1 from journal_entries e
          where e.entry_date between p.start_date and p.end_date)
      order by p.start_date`,
  );
  const status = period?.status ?? 'none';
  const warnings =
    status === 'open'
      ? (await monthTaxSummary(tx, deadline.declaredMonth)).summary.warnings.length
      : 0;

  return {
    today,
    hasCurrentFiscalYear: counts!.hasYear,
    drafts: counts!.drafts,
    teifPending: counts!.teifPending,
    bankAccounts,
    declaration: {
      month: deadline.declaredMonth,
      dueDate: deadline.dueDate,
      daysLeft: deadline.daysLeft,
      status,
      draftCount: counts!.monthDrafts,
      earlierOpenMonths: status === 'none' ? [] : earlier.map((e) => e.month),
      warnings,
    },
    figures: { bank: null, cash: null, clients: null, suppliers: null, taxes: null },
  };
}
