import { z } from 'zod';

const MoneyString = z
  .string()
  .regex(/^\d+(\.\d{1,3})?$/, { message: 'Montant invalide (3 décimales au plus)' });
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'Date invalide' });

export const EntryLineInputSchema = z.object({
  accountId: z.string().uuid({ message: 'Choisissez un compte' }),
  debit: MoneyString.nullable(),
  credit: MoneyString.nullable(),
  label: z.string().trim().max(200).nullish(),
  /** The customer or supplier the line concerns (client/supplier and RS lines). */
  partnerId: z.string().uuid().nullish(),
  /** For the TVA return: the rate code and taxable base behind an amount or tax line. */
  taxCode: z.string().max(20).nullish(),
  taxBase: MoneyString.nullish(),
});

export const EntryInputSchema = z.object({
  journalId: z.string().uuid(),
  date: IsoDate,
  label: z.string().trim().max(200),
  lines: z.array(EntryLineInputSchema).max(200),
});
export type EntryInput = z.infer<typeof EntryInputSchema>;

export const ReverseInputSchema = z.object({ date: IsoDate });

export const JournalSchema = z.object({
  id: z.string(),
  code: z.string(),
  label: z.string(),
  type: z.enum(['sales', 'purchases', 'bank', 'cash', 'general']),
});
export type Journal = z.infer<typeof JournalSchema>;

export const EntryLineSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  accountCode: z.string(),
  accountLabel: z.string(),
  debit: z.string().nullable(),
  credit: z.string().nullable(),
  label: z.string().nullable(),
  partnerId: z.string().nullable(),
  partnerName: z.string().nullable(),
  taxCode: z.string().nullable(),
  taxBase: z.string().nullable(),
});

export const EntrySummarySchema = z.object({
  id: z.string(),
  journal: JournalSchema.pick({ id: true, code: true, label: true }),
  number: z.string().nullable(),
  date: z.string(),
  label: z.string(),
  status: z.enum(['draft', 'posted']),
  reversesEntryId: z.string().nullable(),
  reversedById: z.string().nullable(),
  totalDebit: z.string(),
  totalCredit: z.string(),
});
export type EntrySummary = z.infer<typeof EntrySummarySchema>;

export const EntrySchema = EntrySummarySchema.extend({
  lines: z.array(EntryLineSchema),
  reversesNumber: z.string().nullable(),
  reversedByNumber: z.string().nullable(),
  /** Where the entry came from: quick-sale, quick-purchase, teif… (null when typed line by line). */
  sourceType: z.string().nullable(),
  /** The import that produced it, to get back to the original file. */
  importId: z.string().nullable(),
  postedAt: z.string().nullable(),
});
export type Entry = z.infer<typeof EntrySchema>;
