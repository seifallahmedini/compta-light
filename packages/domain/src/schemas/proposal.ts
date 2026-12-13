import { z } from 'zod';

const confidence = z.enum(['high', 'medium', 'low']);
const source = z.enum(['text', 'ai', 'memory', 'default']);
const field = <T extends z.ZodTypeAny>(value: T) =>
  z.object({ value, confidence, source }).nullable();

/** What confirming a document would book, field by field, with where each value came from. */
export const DocumentProposalSchema = z.object({
  kind: z.enum(['purchase', 'sale']),
  partnerId: z.string().nullable(),
  partnerName: field(z.string()),
  partnerMf: field(z.string()),
  date: field(z.string()),
  reference: field(z.string()),
  totalTtc: field(z.string()),
  taxCode: field(z.string()),
  stamp: z.object({ value: z.boolean(), confidence, source }),
  accountId: field(z.string()),
  categoryCode: z.string().nullable(),
  rsCode: z.string().nullable(),
  /** Currency of the document when not the dinar: no dinar total is proposed. */
  currency: z.string().nullable().optional(),
  /** Required values not found. */
  missing: z.array(z.string()),
  /** Values found but doubtful (low confidence or a failed check). */
  unsure: z.array(z.string()),
  /** Can be confirmed with one tap. */
  ready: z.boolean(),
});
export type DocumentProposal = z.infer<typeof DocumentProposalSchema>;
export type ProposalSource = z.infer<typeof source>;
