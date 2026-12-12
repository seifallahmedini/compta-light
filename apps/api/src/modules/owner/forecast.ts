import { sql } from 'drizzle-orm';
import {
  forecastYearEnd,
  monthlyDeadline,
  Money,
  type YearEndForecastView,
  type YearEndRule,
} from '@compta/domain';
import type { Tx } from '../../db/withTenant.js';
import { conflict } from '../../errors.js';
import { monthTaxSummary } from '../tax/summary.js';

const rows = async <T>(tx: Tx, query: ReturnType<typeof sql>) =>
  (await tx.execute(query)).rows as unknown as T[];

interface YearRow {
  id: string;
  start: string;
  end: string;
  previousIs: string | null;
}

interface Totals {
  turnoverHt: string;
  tvaCollected: string;
  revenue: string;
  expenses: string;
  rsSuffered: string;
  instalmentsPaid: string;
}

/** The monthly return to pay for the month being declared (0 when the month is not open). */
async function monthlyToPay(tx: Tx, today: string): Promise<Money> {
  const { declaredMonth } = monthlyDeadline(today);
  const [period] = await rows<{ status: string }>(
    tx,
    sql`select status from periods where to_char(start_date, 'YYYY-MM') = ${declaredMonth}`,
  );
  if (!period) return Money.zero();
  const { summary } = await monthTaxSummary(tx, declaredMonth);
  return Money.sum(
    [summary.tva.due, summary.withholding.withheldTotal, summary.stampDuty].map((v) =>
      Money.fromString(v),
    ),
  );
}

/**
 * Year-end forecast of the fiscal year covering `today`, from posted entries up to today.
 * Turnover HT is the class 70 movement; TTC adds the TVA collected. Withholding suffered and
 * instalments count their debits only (credits are offsets against the tax, not payments).
 */
export async function ownerForecast(
  tx: Tx,
  today: string,
  project: boolean,
): Promise<YearEndForecastView> {
  const [year] = await rows<YearRow>(
    tx,
    sql`select id, start_date::text as start, end_date::text as "end",
          previous_is::text as "previousIs"
        from fiscal_years where ${today}::date between start_date and end_date limit 1`,
  );
  if (!year) {
    throw conflict('NO_FISCAL_YEAR', 'Aucun exercice ouvert ne couvre la date du jour');
  }
  const until = today < year.end ? today : year.end;

  const [totals] = await rows<Totals>(
    tx,
    sql`
      with roles as (
        select role, account_id from system_accounts
      ), lines as (
        select a.code, l.account_id, l.debit, l.credit
        from entry_lines l
        join journal_entries e on e.id = l.entry_id and e.status = 'posted'
        join accounts a on a.id = l.account_id
        where e.entry_date between ${year.start}::date and ${until}::date
      )
      select
        coalesce(sum(credit - debit) filter (where code like '70%'), 0)::numeric(18,3)::text
          as "turnoverHt",
        coalesce(sum(credit - debit) filter (where account_id in
          (select account_id from roles where role = 'TVA_COLLECTED')), 0)::numeric(18,3)::text
          as "tvaCollected",
        coalesce(sum(credit - debit) filter (where code like '7%'), 0)::numeric(18,3)::text
          as revenue,
        coalesce(sum(debit - credit) filter (where code like '6%'), 0)::numeric(18,3)::text
          as expenses,
        coalesce(sum(debit) filter (where account_id in
          (select account_id from roles where role = 'RS_RECEIVABLE')), 0)::numeric(18,3)::text
          as "rsSuffered",
        coalesce(sum(debit) filter (where account_id in
          (select account_id from roles where role = 'IS_INSTALMENTS')), 0)::numeric(18,3)::text
          as "instalmentsPaid"
      from lines`,
  );
  const m = (v: string) => Money.fromString(v);
  const f = forecastYearEnd({
    yearStart: year.start,
    yearEnd: year.end,
    today,
    turnoverHt: m(totals!.turnoverHt),
    turnoverTtc: m(totals!.turnoverHt).add(m(totals!.tvaCollected)),
    revenue: m(totals!.revenue),
    expenses: m(totals!.expenses),
    rsSuffered: m(totals!.rsSuffered),
    instalmentsPaid: m(totals!.instalmentsPaid),
    previousIs: year.previousIs === null ? null : m(year.previousIs),
    tvaToPay: await monthlyToPay(tx, today),
    project,
  });

  const s = (x: Money) => x.toString();
  const rule = (r: YearEndRule) => ({ ...r });
  return {
    yearStart: f.yearStart,
    yearEnd: f.yearEnd,
    today: f.today,
    elapsedDays: f.elapsedDays,
    yearDays: f.yearDays,
    projected: f.projected,
    projectionNote: f.projectionNote,
    turnoverHt: s(f.turnoverHt),
    turnoverTtc: s(f.turnoverTtc),
    revenue: s(f.revenue),
    expenses: s(f.expenses),
    result: s(f.result),
    is: s(f.is),
    minimumTax: s(f.minimumTax),
    taxDue: s(f.taxDue),
    applied: f.applied,
    css: s(f.css),
    rsSuffered: s(f.rsSuffered),
    instalmentsPaid: s(f.instalmentsPaid),
    instalmentCredit: s(f.instalmentCredit),
    previousIs: f.previousIs && s(f.previousIs),
    instalments: f.instalments.map((i) => ({ ...i, amount: s(i.amount) })),
    balance: s(f.balance),
    balanceDueDate: f.balanceDueDate,
    toSetAside: {
      instalments: s(f.toSetAside.instalments),
      balance: s(f.toSetAside.balance),
      tva: s(f.toSetAside.tva),
      total: s(f.toSetAside.total),
    },
    rules: f.rules.map(rule),
    fiscalYearId: year.id,
  };
}
