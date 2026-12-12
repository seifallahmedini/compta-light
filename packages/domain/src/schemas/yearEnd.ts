import { z } from 'zod';

/** The year-end forecast as sent by the API: amounts are decimal strings (3 decimals). */
const Amount = z.string();

export const YearEndRuleViewSchema = z.object({
  code: z.string(),
  label: z.string(),
  kind: z.enum(['rate', 'amount']),
  rateBp: z.number().int().optional(),
  amount: z.string().optional(),
  source: z.string(),
  validFrom: z.string(),
  validTo: z.string().nullable(),
});

export const YearEndForecastSchema = z.object({
  yearStart: z.string(),
  yearEnd: z.string(),
  today: z.string(),
  elapsedDays: z.number().int(),
  yearDays: z.number().int(),
  projected: z.boolean(),
  projectionNote: z.enum(['TOO_EARLY']).nullable(),
  turnoverHt: Amount,
  turnoverTtc: Amount,
  revenue: Amount,
  expenses: Amount,
  result: Amount,
  is: Amount,
  minimumTax: Amount,
  taxDue: Amount,
  applied: z.enum(['IS', 'MINIMUM']),
  css: Amount,
  rsSuffered: Amount,
  instalmentsPaid: Amount,
  instalmentCredit: Amount,
  previousIs: Amount.nullable(),
  instalments: z.array(
    z.object({ dueDate: z.string(), amount: Amount, status: z.enum(['paid', 'overdue', 'due']) }),
  ),
  balance: Amount,
  balanceDueDate: z.string(),
  toSetAside: z.object({ instalments: Amount, balance: Amount, tva: Amount, total: Amount }),
  rules: z.array(YearEndRuleViewSchema),
  /** Set by the API: the fiscal year the forecast covers. */
  fiscalYearId: z.string(),
});
export type YearEndForecastView = z.infer<typeof YearEndForecastSchema>;

export const PreviousIsInputSchema = z.object({
  /** Last year's IS, "12345.678"; null clears it (first year). */
  previousIs: z
    .string()
    .regex(/^\d+(\.\d{1,3})?$/, 'Montant invalide')
    .nullable(),
});
export type PreviousIsInput = z.infer<typeof PreviousIsInputSchema>;
