import { z } from 'zod';

/** Receipts and invoices dropped by the owner, and the entry or bank line each one justifies. */
export const DOCUMENT_KINDS = ['receipt', 'teif_purchase', 'teif_sale'] as const;
export const DocumentKindSchema = z.enum(DOCUMENT_KINDS);
export type DocumentKind = z.infer<typeof DocumentKindSchema>;

/** Derived, never stored: discarded, else linked when it justifies something, else inbox. */
export const DocumentStatusSchema = z.enum(['inbox', 'linked', 'discarded']);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

/** Values read from a PDF's text, each with the text it was read from. Never posted as is. */
export const DocumentSuggestionsSchema = z.object({
  date: z.object({ value: z.string(), text: z.string() }).optional(),
  partnerMf: z.object({ value: z.string(), text: z.string() }).optional(),
  totalTtc: z.object({ value: z.string(), text: z.string() }).optional(),
  totalHt: z.object({ value: z.string(), text: z.string() }).optional(),
  tva: z.object({ value: z.string(), text: z.string() }).optional(),
  notes: z.array(z.enum(['TOTALS_WITH_STAMP', 'TOTALS_MISMATCH'])).optional(),
});
export type DocumentSuggestions = z.infer<typeof DocumentSuggestionsSchema>;

export const DocumentSchema = z.object({
  id: z.string(),
  kind: DocumentKindSchema,
  status: DocumentStatusSchema,
  originalName: z.string(),
  mime: z.string(),
  size: z.number().int(),
  suggestions: DocumentSuggestionsSchema,
  importId: z.string().nullable(),
  entryId: z.string().nullable(),
  bankLineId: z.string().nullable(),
  /** What the document justifies, for the list. */
  entry: z
    .object({ number: z.string().nullable(), date: z.string(), label: z.string() })
    .nullable(),
  createdAt: z.string(),
});
export type DocumentView = z.infer<typeof DocumentSchema>;

export const DocumentListQuerySchema = z.object({
  status: z.enum(['inbox', 'linked', 'discarded', 'all']).default('inbox'),
});

/** A posted purchase or a bank payment of the year that no document justifies yet. */
export const MissingDocumentSchema = z.object({
  kind: z.enum(['entry', 'bank_line']),
  id: z.string(),
  date: z.string(),
  label: z.string(),
  /** Positive amount paid, TND. */
  amount: z.string(),
  entryNumber: z.string().nullable(),
});
export type MissingDocument = z.infer<typeof MissingDocumentSchema>;
