import { z } from 'zod';
import { CertificateSuggestionsSchema } from './documents.js';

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
