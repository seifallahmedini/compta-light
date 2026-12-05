import { Money } from '@compta/domain';

/** "1190.000" → "1 190,000" (no currency; columns say DT in their header). */
export function formatAmount(value: string | null | undefined): string {
  if (!value) return '';
  return Money.fromString(value).format().replace(/ DT$/, '');
}

/** "2027-01-15" → "15/01/2027". */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** Today as ISO date in the browser's time zone. */
export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Like formatAmount, but blank for zero: report columns read better without rows of "0,000". */
export function formatNonZero(value: string | null | undefined): string {
  if (!value || Money.fromString(value).isZero()) return '';
  return formatAmount(value);
}

/** A signed balance (debit positive) as accountants write it: "1 190,000 D", "250,000 C" or "0,000". */
export function formatBalance(signed: string): string {
  const m = Money.fromString(signed);
  if (m.isZero()) return '0,000';
  return `${formatAmount(m.abs().toString())} ${m.isPositive() ? 'D' : 'C'}`;
}

/** Amount in an account's currency: 3 decimals for dinars, 2 for USD, EUR and the like. */
export function formatCurrencyAmount(value: string | null | undefined, currency: string): string {
  if (!value) return '';
  const text = formatAmount(value);
  return currency === 'TND' ? text : text.replace(/(,\d{2})\d$/, '$1');
}
