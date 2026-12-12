import { normalizeMf } from '../matriculeFiscal.js';
import { Money } from '../money.js';
import type { QuickEntryInput } from '../templates.js';
import { TeifError, type TeifInvoice } from './types.js';

/** Documents imported as sales: invoices and fee notes. Credit notes are entered by hand. */
const SALE_DOCUMENTS = new Set(['I-11', 'I-13']);

/** Which side of the invoice the company is on, from its matricule fiscal; null if neither. */
export function teifDirection(inv: TeifInvoice, companyMf: string): 'sale' | 'purchase' | null {
  const ours = normalizeMf(companyMf);
  if (!ours) return null;
  if (inv.supplier.identifier === ours) return 'sale';
  if (inv.buyer.identifier === ours) return 'purchase';
  return null;
}

export interface TeifClient {
  /** Null while previewing an invoice to a client not created yet. */
  id: string | null;
  name: string;
  /** The client's usual revenue account, if set on the partner. */
  defaultAccountId: string | null;
  /** The withholding the client operates on our invoices, if set on the partner. */
  rsCode: string | null;
}

export interface TeifSaleContext {
  companyMf: string;
  client: TeifClient;
  /** The application's default revenue account (DEFAULT_REVENUE). */
  defaultRevenueAccountId: string;
}

export type TeifSaleReviewNote = 'DEFAULT_ACCOUNT' | 'WITHHOLDING_BY_CLIENT';

export interface TeifSale {
  input: QuickEntryInput;
  review: TeifSaleReviewNote[];
}

/**
 * Maps an invoice the company issued on El Fatoora to a quick-entry sale, built afterwards by
 * `buildQuickEntry` like a typed one. Taxes other than TVA (FODEC…) are collected for the
 * State, not revenue: such invoices are refused here and entered by hand.
 */
export function teifToSale(inv: TeifInvoice, ctx: TeifSaleContext): TeifSale {
  if (teifDirection(inv, ctx.companyMf) !== 'sale') {
    throw new TeifError(
      'TEIF_NOT_OURS',
      `Cette facture a été émise par le matricule ${inv.supplier.identifier || '(absent)'}, pas par votre société`,
      { supplier: inv.supplier.identifier },
    );
  }
  if (!SALE_DOCUMENTS.has(inv.documentType)) {
    throw new TeifError(
      'TEIF_UNSUPPORTED_DOCUMENT',
      inv.documentType === 'I-12'
        ? 'Les factures d’avoir ne s’importent pas encore : saisissez l’avoir à la main'
        : `Type de document ${inv.documentType} non pris en charge (factures et notes d’honoraires uniquement)`,
      { documentType: inv.documentType },
    );
  }
  if (inv.otherTaxes.some((t) => !Money.fromString(t.amount).isZero())) {
    throw new TeifError(
      'TEIF_UNSUPPORTED_DOCUMENT',
      'Cette facture porte des taxes autres que la TVA : saisissez-la à la main',
      { documentType: inv.documentType },
    );
  }

  const review: TeifSaleReviewNote[] = [];
  const accountId = ctx.client.defaultAccountId ?? ctx.defaultRevenueAccountId;
  if (!ctx.client.defaultAccountId) review.push('DEFAULT_ACCOUNT');
  if (ctx.client.rsCode) review.push('WITHHOLDING_BY_CLIENT');

  return {
    input: {
      kind: 'sale',
      date: inv.date,
      reference: inv.number.slice(0, 60),
      partnerId: ctx.client.id,
      partnerName: ctx.client.name,
      lines: inv.lines.map((l) => ({
        accountId,
        label: l.label.slice(0, 200),
        ht: l.ht,
        taxCode: l.taxCode,
      })),
      stamp: Money.fromString(inv.stamp).isZero() ? null : inv.stamp,
      rsCode: ctx.client.rsCode,
      totalTtc: inv.totalTtc,
    },
    review,
  };
}
