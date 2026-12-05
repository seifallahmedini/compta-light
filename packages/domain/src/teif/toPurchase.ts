import { normalizeMf } from '../matriculeFiscal.js';
import { Money } from '../money.js';
import type { QuickEntryInput } from '../templates.js';
import { TeifError, type TeifInvoice } from './types.js';

/** Document types imported as purchases: invoices and fee notes. Credit notes come later. */
const PURCHASE_DOCUMENTS = new Set(['I-11', 'I-13']);

export interface TeifSupplier {
  /** Null while previewing an invoice from a supplier not created yet. */
  id: string | null;
  name: string;
  /** The supplier's usual expense account, if set on the partner. */
  defaultAccountId: string | null;
  rsCode: string | null;
}

export interface TeifPurchaseContext {
  /** The company's own matricule fiscal, as entered at sign-up. */
  companyMf: string;
  supplier: TeifSupplier;
  /** The application's default expense account (DEFAULT_EXPENSE). */
  defaultExpenseAccountId: string;
}

/** Points the user should look at before posting, in plain French. */
export type TeifReviewNote =
  'DEFAULT_ACCOUNT' | 'COMPANY_MF_UNCHECKED' | 'WITHHOLDING_FROM_SUPPLIER' | 'OTHER_TAX_AS_COST';

export interface TeifPurchase {
  input: QuickEntryInput;
  review: TeifReviewNote[];
}

/**
 * Maps a parsed TEIF invoice to a quick-entry purchase. The entry itself is then built by
 * `buildQuickEntry`, so imported and typed invoices follow exactly the same rules; the
 * invoice's printed TTC is passed so a rounding difference is absorbed or refused there.
 */
export function teifToPurchase(inv: TeifInvoice, ctx: TeifPurchaseContext): TeifPurchase {
  if (!PURCHASE_DOCUMENTS.has(inv.documentType)) {
    throw new TeifError(
      'TEIF_UNSUPPORTED_DOCUMENT',
      inv.documentType === 'I-12'
        ? 'Les factures d’avoir ne s’importent pas encore : saisissez l’avoir à la main'
        : `Type de document ${inv.documentType} non pris en charge (factures et notes d’honoraires uniquement)`,
      { documentType: inv.documentType },
    );
  }

  const review: TeifReviewNote[] = [];
  const company = normalizeMf(ctx.companyMf);
  if (!company) review.push('COMPANY_MF_UNCHECKED');
  else if (company !== inv.buyer.identifier) {
    throw new TeifError(
      'TEIF_WRONG_BUYER',
      `Cette facture est adressée au matricule ${inv.buyer.identifier || '(absent)'}, pas à celui de votre société`,
      { buyer: inv.buyer.identifier },
    );
  }

  const accountId = ctx.supplier.defaultAccountId ?? ctx.defaultExpenseAccountId;
  if (!ctx.supplier.defaultAccountId) review.push('DEFAULT_ACCOUNT');

  const lines: QuickEntryInput['lines'] = inv.lines.map((l) => ({
    accountId,
    label: l.label.slice(0, 200),
    ht: l.ht,
    taxCode: l.taxCode,
  }));

  // Other taxes (FODEC…) are a cost for the buyer. When one is part of a TVA rate's base
  // (base on the invoice = lines at that rate + this tax), it bears that rate; otherwise none.
  for (const other of inv.otherTaxes) {
    const amount = Money.fromString(other.amount);
    if (amount.isZero()) continue;
    const rate = inv.taxes.find((t) => {
      const lineSum = Money.sum(
        inv.lines.filter((l) => l.taxCode === t.code).map((l) => Money.fromString(l.ht)),
      );
      return Money.fromString(t.base).sub(lineSum).equals(amount);
    });
    lines.push({
      accountId,
      label: other.name.slice(0, 200),
      ht: amount.toString(),
      taxCode: rate?.code ?? 'TVA0',
    });
    review.push('OTHER_TAX_AS_COST');
  }

  if (ctx.supplier.rsCode) review.push('WITHHOLDING_FROM_SUPPLIER');

  return {
    input: {
      kind: 'purchase',
      date: inv.date,
      reference: inv.number.slice(0, 60),
      partnerId: ctx.supplier.id,
      partnerName: ctx.supplier.name,
      lines,
      stamp: Money.fromString(inv.stamp).isZero() ? null : inv.stamp,
      rsCode: ctx.supplier.rsCode,
      totalTtc: inv.totalTtc,
    },
    review: [...new Set(review)],
  };
}
