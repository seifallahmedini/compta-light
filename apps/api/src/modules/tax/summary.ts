import { desc, eq, lt, sql } from 'drizzle-orm';
import {
  buildTaxSummary,
  monthRange,
  type MonthTaxSummary,
  type TaxRate,
  type TaxSummary,
  type TaxSummaryLine,
} from '@compta/domain';
import { periods, taxRates, taxSummaries } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';

/** Roles the summary reads, in the order used when one account holds several of them. */
const ROLES = [
  'TVA_COLLECTED',
  'TVA_DEDUCTIBLE_FIXED_ASSETS',
  'TVA_DEDUCTIBLE',
  'RS_PAYABLE',
  'RS_RECEIVABLE',
  'STAMP_DUTY_COLLECTED',
];

/** Posted lines of the month that can count in the summary. */
async function monthLines(tx: Tx, from: string, to: string): Promise<TaxSummaryLine[]> {
  const roleList = sql.join(
    ROLES.map((r) => sql`${r}`),
    sql`, `,
  );
  const order = sql.join(
    ROLES.map((r, i) => sql`when ${r} then ${i}`),
    sql` `,
  );
  const res = await tx.execute(sql`
    select e.id as "entryId", j.type as "journalType", a.code as "accountCode",
      (select s.role from system_accounts s
        where s.account_id = l.account_id and s.role in (${roleList})
        order by case s.role ${order} end limit 1) as role,
      l.debit::text as debit, l.credit::text as credit,
      l.tax_code as "taxCode", l.tax_base::text as "taxBase",
      l.partner_id as "partnerId", p.name as "partnerName", p.matricule_fiscal as "partnerMf"
    from entry_lines l
    join journal_entries e on e.id = l.entry_id and e.status = 'posted'
    join journals j on j.id = e.journal_id
    join accounts a on a.id = l.account_id
    left join partners p on p.id = l.partner_id
    where e.entry_date between ${from}::date and ${to}::date
      and (l.tax_code is not null
        or exists (select 1 from system_accounts s where s.account_id = l.account_id and s.role in (${roleList})))
    order by e.entry_date, e.number, l.position`);
  return res.rows as unknown as TaxSummaryLine[];
}

/** The summary of a month: the stored one when the month is locked, computed otherwise. */
export async function monthTaxSummary(tx: Tx, month: string): Promise<MonthTaxSummary> {
  const { from, to } = monthRange(month);
  const [drafts] = (
    await tx.execute(sql`
      select count(*)::int as n from journal_entries
      where status = 'draft' and entry_date between ${from}::date and ${to}::date`)
  ).rows as { n: number }[];
  const draftCount = drafts?.n ?? 0;

  const [period] = await tx
    .select({
      id: periods.id,
      status: periods.status,
      lockedAt: periods.lockedAt,
      lockedBy: periods.lockedBy,
    })
    .from(periods)
    .where(eq(periods.startDate, from))
    .limit(1);
  const periodInfo = period
    ? { ...period, lockedAt: period.lockedAt?.toISOString() ?? null }
    : null;

  const [stored] = await tx
    .select()
    .from(taxSummaries)
    .where(eq(taxSummaries.month, month))
    .limit(1);
  const [previous] = await tx
    .select({ month: taxSummaries.month, data: taxSummaries.data })
    .from(taxSummaries)
    .where(lt(taxSummaries.month, month))
    .orderBy(desc(taxSummaries.month))
    .limit(1);
  const previousCreditMonth = previous?.month ?? null;

  if (stored) {
    return { summary: stored.data, previousCreditMonth, draftCount, period: periodInfo };
  }

  const rates: TaxRate[] = await tx.select().from(taxRates);
  const summary = buildTaxSummary({
    month,
    lines: await monthLines(tx, from, to),
    rates,
    previousCredit: previous?.data.tva.newCredit ?? '0',
  });
  return { summary, previousCreditMonth, draftCount, period: periodInfo };
}

/** Stores the month's summary as declared (called when the period is locked). */
export async function saveTaxSummary(
  tx: Tx,
  ids: { tenantId: string; userId: string },
  period: { id: string; month: string },
): Promise<TaxSummary> {
  const [stored] = await tx
    .select({ data: taxSummaries.data })
    .from(taxSummaries)
    .where(eq(taxSummaries.month, period.month));
  if (stored) return stored.data;
  const { summary } = await monthTaxSummary(tx, period.month);
  await tx.insert(taxSummaries).values({
    tenantId: ids.tenantId,
    periodId: period.id,
    month: period.month,
    data: summary,
    createdBy: ids.userId,
  });
  return summary;
}

/** Removes the stored summary (when the owner unlocks the month). */
export async function deleteTaxSummary(tx: Tx, periodId: string): Promise<void> {
  await tx.delete(taxSummaries).where(eq(taxSummaries.periodId, periodId));
}
