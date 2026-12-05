import { sql } from 'drizzle-orm';
import { Money, monthlyDeadline, monthRange, type Dashboard } from '@compta/domain';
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
  const tax =
    status === 'none' ? null : (await monthTaxSummary(tx, deadline.declaredMonth)).summary;
  const warnings = status === 'open' ? (tax?.warnings.length ?? 0) : 0;
  const taxes = tax && {
    tvaDue: tax.tva.due,
    tvaCredit: tax.tva.newCredit,
    withheld: tax.withholding.withheldTotal,
    stampDuty: tax.stampDuty,
    toPay: Money.sum(
      [tax.tva.due, tax.withholding.withheldTotal, tax.stampDuty].map((v) => Money.fromString(v)),
    ).toString(),
  };
  const balances = await balancesByGroup(tx, today);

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
    figures: {
      bank: balances.get('BANK') ?? null,
      cash: balances.get('CASH') ?? null,
      clients: balances.get('CLIENTS') ?? null,
      // Owed to suppliers: a credit balance, shown positive.
      suppliers: balances.has('SUPPLIERS')
        ? Money.fromString(balances.get('SUPPLIERS')!).neg().toString()
        : null,
      taxes,
    },
  };
}

/**
 * Book balance (debit − credit) of posted entries up to `today`, per group of accounts: the
 * account mapped to a role and its sub-accounts (by code prefix). The bank group is the default
 * bank account plus every account linked to a bank account, each ledger account counted once.
 * A group without any mapped account is absent.
 */
async function balancesByGroup(tx: Tx, today: string): Promise<Map<string, string>> {
  const result = await rows<{ grp: string; balance: string }>(
    tx,
    sql`with roots as (
        select case s.role when 'BANK_DEFAULT' then 'BANK' else s.role::text end as grp, a.code
        from system_accounts s join accounts a on a.id = s.account_id
        where s.role in ('CLIENTS', 'SUPPLIERS', 'CASH', 'BANK_DEFAULT')
        union
        select 'BANK', a.code from bank_accounts b join accounts a on a.id = b.account_id
      ),
      members as (
        select distinct r.grp, acc.id as account_id
        from roots r join accounts acc on acc.code like r.code || '%'
      )
      select m.grp,
        coalesce(sum(l.debit - l.credit) filter (where e.id is not null), 0)::numeric(18,3)::text as balance
      from members m
      left join entry_lines l on l.account_id = m.account_id
      left join journal_entries e on e.id = l.entry_id and e.status = 'posted'
        and e.entry_date <= ${today}::date
      group by m.grp`,
  );
  return new Map(result.map((r) => [r.grp, Money.fromString(r.balance).toString()]));
}
