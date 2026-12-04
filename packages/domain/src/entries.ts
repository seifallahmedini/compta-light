import { Money } from './money.js';

export interface EntryLineDraft {
  accountId: string;
  debit: Money | null;
  credit: Money | null;
  label?: string | null;
}

export interface EntryDraft {
  date: string; // ISO YYYY-MM-DD
  label: string;
  lines: EntryLineDraft[];
}

export interface EntryContext {
  account: (id: string) => { code: string; isPostable: boolean; isArchived: boolean } | undefined;
  /** Status of the period containing `date`, or null if no fiscal year covers it. */
  periodStatus: (date: string) => 'open' | 'locked' | null;
}

export type EntryError =
  | { code: 'LABEL_REQUIRED' }
  | { code: 'INVALID_DATE' }
  | { code: 'NO_PERIOD' }
  | { code: 'PERIOD_LOCKED' }
  | { code: 'TOO_FEW_LINES' }
  | { code: 'LINE_BOTH_SIDES'; line: number }
  | { code: 'LINE_AMOUNT'; line: number }
  | { code: 'ACCOUNT_UNKNOWN'; line: number }
  | { code: 'ACCOUNT_NOT_POSTABLE'; line: number; account: string }
  | { code: 'ACCOUNT_ARCHIVED'; line: number; account: string }
  | { code: 'UNBALANCED'; difference: string };

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Errors that stop an entry from being posted. An empty list means it can be posted. */
export function validateEntry(entry: EntryDraft, ctx: EntryContext): EntryError[] {
  const errors: EntryError[] = [];
  if (!entry.label.trim()) errors.push({ code: 'LABEL_REQUIRED' });
  if (!isValidIsoDate(entry.date)) errors.push({ code: 'INVALID_DATE' });
  else {
    const status = ctx.periodStatus(entry.date);
    if (status === null) errors.push({ code: 'NO_PERIOD' });
    else if (status === 'locked') errors.push({ code: 'PERIOD_LOCKED' });
  }
  if (entry.lines.length < 2) errors.push({ code: 'TOO_FEW_LINES' });

  let debit = Money.zero();
  let credit = Money.zero();
  entry.lines.forEach((line, i) => {
    const hasDebit = line.debit !== null && !line.debit.isZero();
    const hasCredit = line.credit !== null && !line.credit.isZero();
    if (hasDebit && hasCredit) errors.push({ code: 'LINE_BOTH_SIDES', line: i });
    else {
      const amount = hasDebit ? line.debit! : hasCredit ? line.credit! : null;
      if (!amount || !amount.isPositive()) errors.push({ code: 'LINE_AMOUNT', line: i });
    }
    if (line.debit) debit = debit.add(line.debit);
    if (line.credit) credit = credit.add(line.credit);

    const account = ctx.account(line.accountId);
    if (!account) errors.push({ code: 'ACCOUNT_UNKNOWN', line: i });
    else if (account.isArchived)
      errors.push({ code: 'ACCOUNT_ARCHIVED', line: i, account: account.code });
    else if (!account.isPostable)
      errors.push({ code: 'ACCOUNT_NOT_POSTABLE', line: i, account: account.code });
  });

  if (!debit.equals(credit))
    errors.push({ code: 'UNBALANCED', difference: debit.sub(credit).abs().toString() });
  return errors;
}

/** The mirror lines of a reversal (extourne): each debit becomes a credit and vice versa. */
export function reverseLines<T extends { debit: unknown; credit: unknown }>(lines: T[]): T[] {
  return lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit }));
}

export function totals(lines: Pick<EntryLineDraft, 'debit' | 'credit'>[]) {
  const debit = Money.sum(lines.map((l) => l.debit ?? Money.zero()));
  const credit = Money.sum(lines.map((l) => l.credit ?? Money.zero()));
  return { debit, credit, difference: debit.sub(credit) };
}
