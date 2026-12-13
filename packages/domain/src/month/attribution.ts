import type { DocumentKind } from '../schemas/documents.js';

export interface MonthAttributionInput {
  kind: DocumentKind;
  /** Explicit month (YYYY-MM): set on certificates and statements. */
  month?: string | null;
  /** The date read on the document (ISO), if any. */
  proposalDate?: string | null;
  /** Upload time (ISO timestamp). */
  createdAt: string;
}

/**
 * The month a document counts for. A certificate or a statement carries its own month. A
 * receipt or an invoice counts for the month of the date read on it, else the month it was
 * uploaded in.
 */
export function documentMonth(d: MonthAttributionInput): string {
  if (d.month) return d.month;
  if (d.proposalDate) return d.proposalDate.slice(0, 7);
  return d.createdAt.slice(0, 7);
}
