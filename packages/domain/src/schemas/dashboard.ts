import { z } from 'zod';

/** What the dashboard needs, computed by the API in one transaction (counts and balances). */
export const DashboardSchema = z.object({
  /** The day the figures are computed for (ISO). */
  today: z.string(),
  /** Today's calendar year has an open fiscal year. */
  hasCurrentFiscalYear: z.boolean(),
  /** Draft entries, all months. */
  drafts: z.number().int(),
  /** El Fatoora files uploaded and not yet booked. */
  teifPending: z.number().int(),
  /** Owners only: purchases and bank payments of the year without a document. */
  missingDocuments: z.number().int().optional(),
  bankAccounts: z.array(
    z.object({ id: z.string(), label: z.string(), unmatched: z.number().int() }),
  ),
  /** The month to declare now (until the 28th, the previous month). */
  declaration: z.object({
    month: z.string(),
    dueDate: z.string(),
    daysLeft: z.number().int(),
    /** `none` when the month is outside every fiscal year. */
    status: z.enum(['open', 'locked', 'none']),
    draftCount: z.number().int(),
    /** Earlier months with entries still open (they must be declared first). */
    earlierOpenMonths: z.array(z.string()),
    /** Warnings of the month's tax summary (untagged TVA, mismatches). */
    warnings: z.number().int(),
  }),
  /** Book balances of posted entries up to today (millimes as strings); null when unmapped. */
  figures: z.object({
    bank: z.string().nullable(),
    cash: z.string().nullable(),
    /** Owed by clients (debit balance of the clients account). */
    clients: z.string().nullable(),
    /** Owed to suppliers (credit balance of the suppliers account). */
    suppliers: z.string().nullable(),
    /** Of the month to declare; null outside the fiscal years. */
    taxes: z
      .object({
        tvaDue: z.string(),
        tvaCredit: z.string(),
        withheld: z.string(),
        stampDuty: z.string(),
        /** TVA due + RS withheld + stamp duty. */
        toPay: z.string(),
      })
      .nullable(),
  }),
});
export type Dashboard = z.infer<typeof DashboardSchema>;
