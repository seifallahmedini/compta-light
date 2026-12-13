import { eq } from 'drizzle-orm';
import {
  buildProposal,
  normalizeMf,
  validateMf,
  type DocumentView,
  type ProposalPartner,
  type QuickEntryInput,
} from '@compta/domain';
import { accounts, partners } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { accountsRepo } from '../accounts/repo.js';

/** "Société  Générale" → "societe generale": names compare without case, accents or spacing. */
export const nameKey = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

type PartnerRow = typeof partners.$inferSelect;

const asProposalPartner = (p: PartnerRow): ProposalPartner => ({
  id: p.id,
  kind: p.kind,
  name: p.name,
  matriculeFiscal: p.matriculeFiscal,
  defaultAccountId: p.defaultAccountId,
  defaultTaxCode: p.defaultTaxCode,
  rsCode: p.rsCode,
});

/** The company's partner for a document: by matricule fiscal first, then by name. */
export function matchPartner(
  all: PartnerRow[],
  mf: string | null | undefined,
  name: string | null | undefined,
): PartnerRow | null {
  const canonical = mf ? normalizeMf(mf) : null;
  if (canonical) {
    const byMf = all.find((p) => p.matriculeFiscal === canonical && !p.isArchived);
    if (byMf) return byMf;
  }
  if (name) {
    const key = nameKey(name);
    if (key) return all.find((p) => !p.isArchived && nameKey(p.name) === key) ?? null;
  }
  return null;
}

/** Context shared by every proposal of a request: partners, accounts, default accounts. */
export async function proposalContext(tx: Tx) {
  const [all, chart, system] = await Promise.all([
    tx.select().from(partners),
    tx
      .select({ id: accounts.id, code: accounts.code, archivedAt: accounts.archivedAt })
      .from(accounts),
    accountsRepo(tx).listSystemAccounts(),
  ]);
  const role = (r: string) => system.find((s) => s.role === r)?.accountId;
  return {
    partners: all,
    accounts: chart.map((a) => ({ ...a, archivedAt: a.archivedAt ? String(a.archivedAt) : null })),
    system: { DEFAULT_EXPENSE: role('DEFAULT_EXPENSE'), DEFAULT_REVENUE: role('DEFAULT_REVENUE') },
  };
}

export type ProposalContext = Awaited<ReturnType<typeof proposalContext>>;

/** Adds what confirming would book to inbox receipts. */
export function withProposal(doc: DocumentView, ctx: ProposalContext): DocumentView {
  if (doc.kind !== 'receipt' || doc.status !== 'inbox') return doc;
  const s = doc.suggestions;
  const partner = matchPartner(ctx.partners, s.partnerMf?.value, s.partnerName?.value);
  return {
    ...doc,
    proposal: buildProposal({
      suggestions: s,
      partner: partner ? asProposalPartner(partner) : null,
      accounts: ctx.accounts,
      system: ctx.system,
    }),
  };
}

/**
 * Before booking a receipt: finds or creates the partner, so the entry is linked to it and the
 * duplicate check runs; with `remember`, keeps the account and rate on the partner.
 */
export async function resolvePartner(
  tx: Tx,
  tenantId: string,
  doc: DocumentView,
  input: QuickEntryInput,
  remember: boolean,
): Promise<QuickEntryInput> {
  let partnerId = input.partnerId ?? null;
  const wanted = input.kind === 'sale' ? 'client' : 'supplier';
  if (!partnerId && input.partnerName?.trim()) {
    const all = await tx.select().from(partners);
    const mf = doc.suggestions.partnerMf?.value;
    const found = matchPartner(all, mf, input.partnerName);
    if (found) {
      partnerId = found.id;
      if (found.kind !== wanted && found.kind !== 'both') {
        await tx.update(partners).set({ kind: 'both' }).where(eq(partners.id, found.id));
      }
    } else {
      const validMf = mf && !validateMf(mf) ? normalizeMf(mf) : null;
      const [created] = await tx
        .insert(partners)
        .values({
          tenantId,
          kind: wanted,
          name: input.partnerName.trim().slice(0, 200),
          matriculeFiscal: validMf,
        })
        .returning({ id: partners.id });
      partnerId = created!.id;
    }
  }
  if (partnerId && remember) {
    const line = input.lines[0];
    if (line) {
      await tx
        .update(partners)
        .set({ defaultAccountId: line.accountId, defaultTaxCode: line.taxCode })
        .where(eq(partners.id, partnerId));
    }
  }
  return { ...input, partnerId };
}
