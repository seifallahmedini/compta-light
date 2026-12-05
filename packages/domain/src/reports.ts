import { z } from 'zod';
import { accountClass, type AccountClass } from './accounts.js';
import { Money } from './money.js';

/** NC 01 class titles, as printed on a balance générale. */
export const CLASS_LABELS: Record<AccountClass, string> = {
  1: 'Comptes de capitaux propres et passifs non courants',
  2: 'Comptes d’actifs non courants',
  3: 'Comptes de stocks',
  4: 'Comptes de tiers',
  5: 'Comptes financiers',
  6: 'Comptes de charges',
  7: 'Comptes de produits',
};

const Amount = z.string();
const Side = Amount.nullable();

/** A signed balance (debit positive) shown on one side, as accountants read it. */
export function splitBalance(signed: string): { debit: string | null; credit: string | null } {
  const m = Money.fromString(signed);
  if (m.isZero()) return { debit: null, credit: null };
  return m.isPositive()
    ? { debit: m.toString(), credit: null }
    : { debit: null, credit: m.abs().toString() };
}

export const TrialBalanceAmountsSchema = z.object({
  openingDebit: Side,
  openingCredit: Side,
  debit: Amount,
  credit: Amount,
  closingDebit: Side,
  closingCredit: Side,
});
export type TrialBalanceAmounts = z.infer<typeof TrialBalanceAmountsSchema>;

export const TrialBalanceRowSchema = TrialBalanceAmountsSchema.extend({
  accountId: z.string(),
  code: z.string(),
  label: z.string(),
});
export type TrialBalanceRow = z.infer<typeof TrialBalanceRowSchema>;

export const TrialBalanceSchema = z.object({
  from: z.string(),
  to: z.string(),
  classes: z.array(
    z.object({
      class: z.number().int(),
      label: z.string(),
      rows: z.array(TrialBalanceRowSchema),
      subtotal: TrialBalanceAmountsSchema,
    }),
  ),
  totals: TrialBalanceAmountsSchema,
});
export type TrialBalance = z.infer<typeof TrialBalanceSchema>;

/** Per account, from the database: signed opening balance and movements in the period. */
export interface TrialBalanceInput {
  accountId: string;
  code: string;
  label: string;
  opening: string;
  debit: string;
  credit: string;
}

interface Acc {
  openingDebit: Money;
  openingCredit: Money;
  debit: Money;
  credit: Money;
  closingDebit: Money;
  closingCredit: Money;
}
const zeroAcc = (): Acc => ({
  openingDebit: Money.zero(),
  openingCredit: Money.zero(),
  debit: Money.zero(),
  credit: Money.zero(),
  closingDebit: Money.zero(),
  closingCredit: Money.zero(),
});
const sideOf = (m: Money) => (m.isZero() ? null : m.toString());

/**
 * Builds the balance générale: one row per account with activity, grouped by class.
 * Subtotals add each column as shown (an account in credit adds to the credit column),
 * which is how a printed balance is checked.
 */
export function buildTrialBalance(
  input: TrialBalanceInput[],
  range: { from: string; to: string } = { from: '', to: '' },
): TrialBalance {
  const byClass = new Map<AccountClass, { rows: TrialBalanceRow[]; acc: Acc }>();
  const totals = zeroAcc();
  const sorted = [...input].sort((a, b) => a.code.localeCompare(b.code));

  for (const r of sorted) {
    const opening = Money.fromString(r.opening);
    const debit = Money.fromString(r.debit);
    const credit = Money.fromString(r.credit);
    if (opening.isZero() && debit.isZero() && credit.isZero()) continue;
    const closing = opening.add(debit).sub(credit);
    const amounts: Acc = {
      openingDebit: opening.isPositive() ? opening : Money.zero(),
      openingCredit: opening.isNegative() ? opening.abs() : Money.zero(),
      debit,
      credit,
      closingDebit: closing.isPositive() ? closing : Money.zero(),
      closingCredit: closing.isNegative() ? closing.abs() : Money.zero(),
    };
    const cls = accountClass(r.code);
    const group = byClass.get(cls) ?? { rows: [], acc: zeroAcc() };
    byClass.set(cls, group);
    group.rows.push({
      accountId: r.accountId,
      code: r.code,
      label: r.label,
      openingDebit: sideOf(amounts.openingDebit),
      openingCredit: sideOf(amounts.openingCredit),
      debit: debit.toString(),
      credit: credit.toString(),
      closingDebit: sideOf(amounts.closingDebit),
      closingCredit: sideOf(amounts.closingCredit),
    });
    for (const key of Object.keys(amounts) as (keyof Acc)[]) {
      group.acc[key] = group.acc[key].add(amounts[key]);
      totals[key] = totals[key].add(amounts[key]);
    }
  }

  const show = (a: Acc): TrialBalanceAmounts => ({
    openingDebit: a.openingDebit.toString(),
    openingCredit: a.openingCredit.toString(),
    debit: a.debit.toString(),
    credit: a.credit.toString(),
    closingDebit: a.closingDebit.toString(),
    closingCredit: a.closingCredit.toString(),
  });

  return {
    ...range,
    classes: [...byClass.entries()]
      .sort(([a], [b]) => a - b)
      .map(([cls, g]) => ({
        class: cls,
        label: CLASS_LABELS[cls],
        rows: g.rows,
        subtotal: show(g.acc),
      })),
    totals: show(totals),
  };
}

/** Running balance (debit positive) after each line, starting from the opening balance. */
export function runningBalance<L extends { debit: string | null; credit: string | null }>(
  opening: string,
  lines: L[],
): (L & { balance: string })[] {
  let balance = Money.fromString(opening);
  return lines.map((l) => {
    balance = balance
      .add(l.debit ? Money.fromString(l.debit) : Money.zero())
      .sub(l.credit ? Money.fromString(l.credit) : Money.zero());
    return { ...l, balance: balance.toString() };
  });
}

export const LedgerLineSchema = z.object({
  entryId: z.string(),
  number: z.string(),
  date: z.string(),
  journalCode: z.string(),
  accountCode: z.string(),
  label: z.string(),
  debit: Side,
  credit: Side,
  balance: Amount,
});
export type LedgerLine = z.infer<typeof LedgerLineSchema>;

export const GeneralLedgerSchema = z.object({
  from: z.string(),
  to: z.string(),
  account: z.object({
    id: z.string(),
    code: z.string(),
    label: z.string(),
    isPostable: z.boolean(),
  }),
  opening: Amount,
  lines: z.array(LedgerLineSchema),
  totalDebit: Amount,
  totalCredit: Amount,
  closing: Amount,
});
export type GeneralLedger = z.infer<typeof GeneralLedgerSchema>;

export const JournalListingSchema = z.object({
  from: z.string(),
  to: z.string(),
  journal: z.object({ id: z.string(), code: z.string(), label: z.string() }),
  entries: z.array(
    z.object({
      id: z.string(),
      number: z.string(),
      date: z.string(),
      label: z.string(),
      lines: z.array(
        z.object({
          accountCode: z.string(),
          accountLabel: z.string(),
          label: z.string().nullable(),
          debit: Side,
          credit: Side,
        }),
      ),
    }),
  ),
  totalDebit: Amount,
  totalCredit: Amount,
});
export type JournalListing = z.infer<typeof JournalListingSchema>;

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const ReportRangeSchema = z.object({
  from: IsoDate,
  to: IsoDate,
  format: z.enum(['json', 'csv', 'pdf']).default('json'),
});
