import { z } from 'zod';

/** Calendar fiscal years only in the MVP (plan open question 6). Dates are ISO 'YYYY-MM-DD'. */
export interface PeriodBounds {
  month: number;
  startDate: string;
  endDate: string;
}

export const FiscalYearInputSchema = z.object({
  year: z
    .number({ message: 'Indiquez une année' })
    .int({ message: 'Indiquez une année' })
    .min(2000, { message: 'Année trop ancienne' })
    .max(2100, { message: 'Année trop lointaine' }),
});

const pad = (n: number) => String(n).padStart(2, '0');

export function monthlyPeriods(year: number): PeriodBounds[] {
  if (!Number.isInteger(year) || year < 1900 || year > 2200)
    throw new Error(`Invalid year ${year}`);
  return Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      month,
      startDate: `${year}-${pad(month)}-01`,
      endDate: `${year}-${pad(month)}-${pad(lastDay)}`,
    };
  });
}

/** ISO dates compare correctly as strings. */
export function findPeriod<T extends PeriodBounds>(periods: T[], date: string): T | undefined {
  return periods.find((p) => p.startDate <= date && date <= p.endDate);
}

export const PeriodStatusSchema = z.enum(['open', 'locked']);

export const FiscalYearSchema = z.object({
  id: z.string(),
  year: z.number(),
  startDate: z.string(),
  endDate: z.string(),
  periods: z.array(
    z.object({
      id: z.string(),
      month: z.number(),
      startDate: z.string(),
      endDate: z.string(),
      status: PeriodStatusSchema,
    }),
  ),
});
export type FiscalYear = z.infer<typeof FiscalYearSchema>;
