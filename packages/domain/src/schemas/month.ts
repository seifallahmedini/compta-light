import { z } from 'zod';
import {
  DocumentSchema,
  CertificateSuggestionsSchema,
  MissingDocumentSchema,
} from './documents.js';

const Money = z
  .string()
  .regex(/^\d+(\.\d{1,3})?$/, 'Montant attendu avec au plus 3 décimales')
  .transform((v) => v);
export const MonthKeySchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois attendu : AAAA-MM');

/** What the owner confirms after reading (or typing) an RS certificate. */
export const ConfirmCertificateInputSchema = z.object({
  /** An existing customer; otherwise one is found by matricule or name, or created. */
  payerPartnerId: z.string().uuid().nullish(),
  payerName: z.string().trim().min(1).max(200),
  payerMf: z.string().trim().max(40).nullish(),
  month: MonthKeySchema,
  date: z.string().date().nullish(),
  reference: z.string().trim().max(60).nullish(),
  base: Money,
  /** Basis points: 150 = 1,5 %. */
  rateBp: z.number().int().min(1).max(10000),
  amount: Money,
  /** The sale the certificate belongs to, chosen by the owner. */
  entryId: z.string().uuid().nullish(),
});
export type ConfirmCertificateInput = z.infer<typeof ConfirmCertificateInputSchema>;

export const RsCertificateSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  partnerId: z.string().uuid().nullable(),
  payerName: z.string(),
  payerMf: z.string().nullable(),
  month: MonthKeySchema,
  date: z.string().nullable(),
  reference: z.string().nullable(),
  base: z.string(),
  rateBp: z.number().int(),
  amount: z.string(),
  entryId: z.string().uuid().nullable(),
});
export type RsCertificate = z.infer<typeof RsCertificateSchema>;

/** A sale of the month with a retenue booked on it: a place a certificate can belong to. */
export const RsSaleCandidateSchema = z.object({
  entryId: z.string().uuid(),
  partnerId: z.string().uuid().nullable(),
  partnerName: z.string(),
  date: z.string(),
  label: z.string(),
  amount: z.string(),
});
export type RsSaleCandidate = z.infer<typeof RsSaleCandidateSchema>;

export const CertificateProposalSchema = z.object({
  /** What was read, or empty when nothing was read. */
  reading: CertificateSuggestionsSchema,
  month: MonthKeySchema,
  /** The customer already known for this payer, if any. */
  payer: z.object({ partnerId: z.string().uuid(), name: z.string() }).nullable(),
  /** The month's sales with a retenue, the customer's first. */
  candidates: z.array(RsSaleCandidateSchema),
  /** The candidate whose booked amount equals the certificate amount, when exactly one does. */
  suggestedEntryId: z.string().uuid().nullable(),
});
export type CertificateProposal = z.infer<typeof CertificateProposalSchema>;

export const SlotSchema = z.object({
  state: z.enum(['ok', 'missing', 'todo']),
  count: z.number().int(),
});
export const GapSchema = z.object({
  code: z.enum([
    'INBOX',
    'FOREIGN_WITHOUT_DINAR',
    'DRAFTS',
    'PURCHASE_WITHOUT_DOCUMENT',
    'CERTIFICATE_MISSING',
    'CERTIFICATE_MISMATCH',
    'CERTIFICATE_AMBIGUOUS',
    'STATEMENT_MISSING',
  ]),
  count: z.number().int(),
});
export const MonthChecklistSchema = z.object({
  slots: z.object({
    purchases: SlotSchema,
    sales: SlotSchema,
    certificates: SlotSchema,
    statement: SlotSchema,
  }),
  blockers: z.object({
    inbox: z.number().int(),
    drafts: z.number().int(),
    foreignWithoutDinar: z.number().int(),
  }),
  gaps: z.array(GapSchema),
  ready: z.boolean(),
});

export const DeadlineInfoSchema = z.object({
  dueDate: z.string(),
  /** The 28th is assumed because the filing status is not known. */
  assumed: z.boolean(),
  daysLeft: z.number().int(),
});

export const RsLineViewSchema = z.object({
  entryId: z.string().uuid(),
  status: z.enum(['certified', 'missing', 'mismatch', 'ambiguous']),
  partnerName: z.string(),
  date: z.string(),
  label: z.string(),
  bookedAmount: z.string(),
  certifiedAmount: z.string().optional(),
  certificateIds: z.array(z.string().uuid()),
  candidateEntryIds: z.array(z.string().uuid()).optional(),
});

export const MonthFiguresSchema = z.object({
  tvaCollected: z.string(),
  tvaDeductible: z.string(),
  previousCredit: z.string(),
  /** TVA to pay for the month (0 when there is a credit). */
  tvaDue: z.string(),
  /** TVA credit carried to the next month. */
  newCredit: z.string(),
  /** Retenue à la source withheld on suppliers: to pay over. */
  rsToPay: z.string(),
  /** Retenue withheld by customers on our invoices: a credit against the IS. */
  rsSuffered: z.string(),
  stampDuty: z.string(),
  /** TVA due + retenue to pay over + stamp duty. */
  totalToPay: z.string(),
  /** The month is not closed and something is still open: the figures can still move. */
  provisional: z.boolean(),
});

export const MonthDetailSchema = z.object({
  month: MonthKeySchema,
  closed: z.boolean(),
  periodId: z.string().uuid().nullable(),
  checklist: MonthChecklistSchema,
  /** Documents of the month still to process (not booked). */
  inbox: z.array(DocumentSchema),
  certificates: z.array(DocumentSchema),
  statements: z.array(DocumentSchema),
  purchasesWithoutDocument: z.array(MissingDocumentSchema),
  figures: MonthFiguresSchema,
  /** The year's tax estimate as of the end of the month (acompte and IS); null without a year. */
  estimate: z
    .object({
      tax: z.string(),
      applied: z.enum(['IS', 'MINIMUM']),
      rsSuffered: z.string(),
      nextInstalment: z.object({ dueDate: z.string(), amount: z.string() }).nullable(),
    })
    .nullable(),
  rs: z.object({
    lines: z.array(RsLineViewSchema),
    certificates: z.array(RsCertificateSchema),
    /** Certificates that match no sale of the month. */
    orphanIds: z.array(z.string().uuid()),
  }),
  deadline: DeadlineInfoSchema,
  remoteDeclaration: z.boolean().nullable(),
});
export type MonthDetail = z.infer<typeof MonthDetailSchema>;

export const MonthListItemSchema = z.object({
  month: MonthKeySchema,
  closed: z.boolean(),
  ready: z.boolean(),
  gapCount: z.number().int(),
  deadline: DeadlineInfoSchema,
});
export const MonthListSchema = z.object({
  months: z.array(MonthListItemSchema),
  remoteDeclaration: z.boolean().nullable(),
});
export type MonthList = z.infer<typeof MonthListSchema>;

export const CloseMonthInputSchema = z.object({ acceptGaps: z.boolean().optional() });
export const RemoteDeclarationInputSchema = z.object({ remoteDeclaration: z.boolean() });
