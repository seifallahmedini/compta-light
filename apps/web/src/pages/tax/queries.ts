import type { MonthTaxSummary, TaxSummary } from '@compta/domain';
import { api } from '../../api/client';

export const taxSummaryKey = (month: string) => ['tax-summary', month] as const;

export const fetchTaxSummary = (month: string) =>
  api<MonthTaxSummary>(`/tax/summary?month=${month}`);

export const taxSummaryPdfUrl = (month: string) => `/api/tax/summary?month=${month}&format=pdf`;

export const lockPeriod = (periodId: string) =>
  api<TaxSummary>(`/periods/${periodId}/lock`, { method: 'POST' });

export const unlockPeriod = (periodId: string, reason: string) =>
  api<void>(`/periods/${periodId}/unlock`, { method: 'POST', body: { reason } });

/** "2027-03" → "mars 2027". */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y!, m! - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
}

/** The month n months after (or before) "YYYY-MM". */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y!, m! - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** The 28th of the month after: when the return for `month` is due. */
export function dueDateOf(month: string): Date {
  const [y, m] = month.split('-').map(Number);
  return new Date(y!, m!, 28);
}
