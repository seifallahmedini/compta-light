import type { FiscalYear } from '@compta/domain';
import { api } from '../../api/client';

export const fiscalYearsQueryKey = ['fiscal-years'] as const;
export const fetchFiscalYears = () => api<FiscalYear[]>('/fiscal-years');

/** The year to suggest: the current one if none is open, else the year after the last. */
export function suggestedYear(years: FiscalYear[], today = new Date()): number {
  if (years.length === 0) return today.getFullYear();
  return Math.max(...years.map((y) => y.year)) + 1;
}
