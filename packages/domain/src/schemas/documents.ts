import { z } from 'zod';
import { DocumentProposalSchema } from './proposal.js';

/** Receipts and invoices dropped by the owner, and the entry or bank line each one justifies. */
export const DOCUMENT_KINDS = [
  'receipt',
  'teif_purchase',
  'teif_sale',
  /** A retenue à la source certificate given by a customer: evidence for one month. */
  'rs_certificate',
  /** A monthly bank statement: stored as proof for its month, never read. */
  'bank_statement',
] as const;
export const DocumentKindSchema = z.enum(DOCUMENT_KINDS);
export type DocumentKind = z.infer<typeof DocumentKindSchema>;

/** Derived, never stored: discarded, else linked when it justifies something, else inbox. */
export const DocumentStatusSchema = z.enum(['inbox', 'linked', 'discarded']);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

/** How sure a read value is: text-layer exact match, AI reading, or memory and defaults. */
export const ConfidenceSchema = z.enum(['high', 'medium', 'low']);
export type Confidence = z.infer<typeof ConfidenceSchema>;
export const SuggestionSourceSchema = z.enum(['text', 'ai']);

const read = z.object({
  value: z.string(),
  text: z.string(),
  /** Absent on text-layer values (read exactly): treated as high. */
  confidence: ConfidenceSchema.optional(),
  source: SuggestionSourceSchema.optional(),
});

export const SUGGESTION_NOTES = [
  'TOTALS_WITH_STAMP',
  'TOTALS_MISMATCH',
  'UNKNOWN_RATE',
  'DATE_FUTURE',
  'DATE_IMPLAUSIBLE',
  'MF_INVALID',
  'MIXED_RATES',
  /** Amounts in a currency other than the dinar: the owner enters the dinar amount. */
  'FOREIGN_CURRENCY',
] as const;

/**
 * Values read from a document (PDF text layer or AI reading), each with the text it was read
 * from so the owner can check it. Never posted as is: the owner confirms.
 */
export const CERTIFICATE_NOTES = [
  'AMOUNT_MISMATCH',
  'UNUSUAL_RATE',
  'MF_INVALID',
  'DATE_FUTURE',
  'DATE_IMPLAUSIBLE',
] as const;

/** What was read on a retenue à la source certificate, each value with the text it came from. */
export const CertificateSuggestionsSchema = z.object({
  payerName: read.optional(),
  payerMf: read.optional(),
  date: read.optional(),
  reference: read.optional(),
  /** Amount the withholding was computed on, TND. */
  base: read.optional(),
  /** Rate in basis points, as a string ("150" = 1,5 %). */
  rateBp: read.optional(),
  /** Amount withheld, TND. */
  amount: read.optional(),
  notes: z.array(z.enum(CERTIFICATE_NOTES)).optional(),
});
export type CertificateSuggestions = z.infer<typeof CertificateSuggestionsSchema>;

export const DocumentSuggestionsSchema = z.object({
  /** Only on RS certificates. */
  certificate: CertificateSuggestionsSchema.optional(),
  date: read.optional(),
  partnerMf: read.optional(),
  partnerName: read.optional(),
  reference: read.optional(),
  totalTtc: read.optional(),
  totalHt: read.optional(),
  tva: read.optional(),
  taxCode: read.optional(),
  /** "sale" when the document is one we issued (our matricule fiscal as the issuer). */
  direction: read.optional(),
  /** ISO code of the totals' currency, only when not the dinar (e.g. "USD"). */
  currency: read.optional(),
  notes: z.array(z.enum(SUGGESTION_NOTES)).optional(),
  /** Set when an AI reading ran: which model, and how it went. */
  ai: z
    .object({
      model: z.string(),
      outcome: z.enum(['ok', 'checks_failed', 'error', 'timeout']),
      retried: z.boolean(),
      at: z.string(),
    })
    .optional(),
});
export type DocumentSuggestions = z.infer<typeof DocumentSuggestionsSchema>;

export const DocumentSchema = z.object({
  id: z.string(),
  kind: DocumentKindSchema,
  /** The month a certificate or a statement belongs to (YYYY-MM); null for other kinds. */
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .nullable()
    .optional(),
  status: DocumentStatusSchema,
  originalName: z.string(),
  mime: z.string(),
  size: z.number().int(),
  suggestions: DocumentSuggestionsSchema,
  importId: z.string().nullable(),
  entryId: z.string().nullable(),
  bankLineId: z.string().nullable(),
  /** For inbox receipts: what confirming would book (suggestions + supplier memory). */
  proposal: DocumentProposalSchema.optional(),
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
