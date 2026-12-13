import type { Confidence, DocumentSuggestions } from '../schemas/documents.js';
import type { DocumentProposal, ProposalSource } from '../schemas/proposal.js';
import {
  categoryOfAccount,
  resolveCategory,
  type CategoryContext,
  type EntryKind,
} from './categories.js';

/** What the app remembers about a supplier or client. */
export interface ProposalPartner {
  id: string;
  kind: 'supplier' | 'client' | 'both';
  name: string;
  matriculeFiscal: string | null;
  defaultAccountId: string | null;
  defaultTaxCode: string | null;
  rsCode: string | null;
}

export interface ProposalInput extends CategoryContext {
  suggestions: DocumentSuggestions;
  partner: ProposalPartner | null;
}

type Field<T> = { value: T; confidence: Confidence; source: ProposalSource } | null;

const fromRead = (r: DocumentSuggestions[keyof DocumentSuggestions]): Field<string> => {
  if (!r || Array.isArray(r) || !('value' in r)) return null;
  return {
    value: r.value,
    confidence: r.confidence ?? 'high',
    source: r.source ?? 'text',
  };
};

/** Needed for one-tap confirm; a missing reference alone is fine (a ticket reference is built). */
const REQUIRED = ['partnerName', 'date', 'reference', 'totalTtc', 'taxCode', 'accountId'] as const;

/**
 * Merges what was read on a document with what is remembered about the partner. Memory fills
 * the partner, category, rate and withholding, never totals or dates. Memory and defaults are
 * "medium": shown to the owner, but not blocking.
 */
export function buildProposal(input: ProposalInput): DocumentProposal {
  const { suggestions: s, partner } = input;
  // A document we issued is a sale; otherwise what the partner usually is.
  const kind: EntryKind =
    s.direction?.value === 'sale' || (!s.direction && partner?.kind === 'client')
      ? 'sale'
      : 'purchase';
  // A foreign-currency total is not a dinar amount: the owner enters the dinar amount.
  const currency = s.currency?.value ?? null;

  const partnerName: Field<string> = partner
    ? { value: partner.name, confidence: 'high', source: 'memory' }
    : fromRead(s.partnerName);
  const partnerMf = fromRead(s.partnerMf);
  const date = fromRead(s.date);
  const reference = fromRead(s.reference);
  const totalTtc = currency ? null : fromRead(s.totalTtc);

  const mixed = s.notes?.includes('MIXED_RATES') ?? false;
  const readRate = fromRead(s.taxCode);
  const taxCode: Field<string> = mixed
    ? null
    : (readRate ??
      (partner?.defaultTaxCode
        ? { value: partner.defaultTaxCode, confidence: 'medium', source: 'memory' }
        : { value: 'TVA19', confidence: 'medium', source: 'default' }));

  const withStamp = s.notes?.includes('TOTALS_WITH_STAMP') ?? false;
  const stamp = withStamp
    ? { value: true, confidence: 'high' as const, source: 'text' as const }
    : { value: false, confidence: 'medium' as const, source: 'default' as const };

  const remembered =
    partner?.defaultAccountId &&
    input.accounts.some((a) => a.id === partner.defaultAccountId && !a.archivedAt)
      ? partner.defaultAccountId
      : null;
  const fallback = resolveCategory(kind === 'sale' ? 'AUTRES_VENTES' : 'AUTRES_DEPENSES', input);
  const accountId: Field<string> = remembered
    ? { value: remembered, confidence: 'medium', source: 'memory' }
    : fallback.accountId
      ? { value: fallback.accountId, confidence: 'medium', source: 'default' }
      : null;
  const categoryCode = accountId ? categoryOfAccount(accountId.value, kind, input) : null;

  const fields = { partnerName, date, reference, totalTtc, taxCode, accountId };
  const missing: string[] = REQUIRED.filter((k) => !fields[k]);
  const unsure = (Object.keys(fields) as (keyof typeof fields)[]).filter(
    (k) => fields[k]?.confidence === 'low',
  );
  const blocking = missing.filter((k) => k !== 'reference');

  return {
    kind,
    partnerId: partner?.id ?? null,
    partnerName,
    partnerMf,
    date,
    reference,
    totalTtc,
    taxCode,
    stamp,
    accountId,
    categoryCode,
    rsCode: partner?.rsCode ?? null,
    currency,
    missing,
    unsure,
    ready: blocking.length === 0 && unsure.length === 0,
  };
}
