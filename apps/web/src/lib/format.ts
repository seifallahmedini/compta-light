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
