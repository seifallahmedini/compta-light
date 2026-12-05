import { z } from 'zod';
import { amountInWords } from './amountInWords.js';
import { formatMf } from './matriculeFiscal.js';
import { Money } from './money.js';
import { rateFor, type TaxRate } from './tax.js';
import type { TeifInvoice } from './teif/types.js';
import type { BuiltEntry, QuickEntryInput } from './templates.js';

/**
 * An invoice laid out for reading: what a paper invoice shows, built from what was typed in
 * quick entry or read from an El Fatoora file. One model for every preview, so the invoice on
 * screen always shows the totals that are booked. It is a control view, not an issued invoice.
 */
const PartySchema = z.object({
  name: z.string().nullable(),
  /** Display form ("1234567A/B/M/000"), or the raw identifier when it is not an MF. */
  mf: z.string().nullable(),
  address: z.string().nullable(),
});
export type InvoiceParty = z.infer<typeof PartySchema>;

/** Code de la TVA art. 18-II mentions the invoice lacks. */
export const MISSING_MENTIONS = ['PARTNER', 'SELLER_MF', 'BUYER_MF', 'NUMBER', 'LINES'] as const;
export type MissingMention = (typeof MISSING_MENTIONS)[number];

export const InvoiceViewSchema = z.object({
  source: z.enum(['quick', 'teif', 'reduced']),
  /** "Facture", "Avoir"… */
  title: z.string(),
  number: z.string(),
  date: z.string(),
  seller: PartySchema,
  buyer: PartySchema,
  lines: z.array(
    z.object({
      label: z.string(),
      quantity: z.string().nullable(),
      unitPrice: z.string().nullable(),
      ht: z.string(),
      taxLabel: z.string().nullable(),
    }),
  ),
  taxes: z.array(z.object({ label: z.string(), base: z.string(), amount: z.string() })),
  otherTaxes: z.array(
    z.object({ name: z.string(), base: z.string().nullable(), amount: z.string() }),
  ),
  totalHt: z.string(),
  totalTva: z.string(),
  stamp: z.string(),
  totalTtc: z.string(),
  withholding: z.object({ label: z.string(), amount: z.string() }).nullable(),
  /** TTC minus withholding: what is actually paid. */
  net: z.string(),
  amountInWords: z.string(),
  /** El Fatoora only. */
  ttnRef: z.string().nullable(),
  cev: z.string().nullable(),
  signed: z.boolean(),
  signingTime: z.string().nullable(),
  missing: z.array(z.enum(MISSING_MENTIONS)),
});
export type InvoiceView = z.infer<typeof InvoiceViewSchema>;

export interface InvoiceParties {
  company: { name: string; matriculeFiscal: string };
  partner: { name: string; matriculeFiscal: string | null; address: string | null } | null;
  /** Label of an account, used for lines typed without a label. */
  accountLabel: (accountId: string) => string | null;
}

const mf = (canonical: string | null) =>
  canonical && /^[0-9]{7}[A-Z]{3}[0-9]{3}$/.test(canonical) ? formatMf(canonical) : canonical;

/** What the invoice must show and doesn't (art. 18-II), from the reader's side. */
export function missingMentions(
  v: Pick<InvoiceView, 'seller' | 'buyer' | 'number' | 'lines'>,
): MissingMention[] {
  const missing: MissingMention[] = [];
  if (!v.seller.name || !v.buyer.name) missing.push('PARTNER');
  else {
    if (!v.seller.mf) missing.push('SELLER_MF');
    if (!v.buyer.mf) missing.push('BUYER_MF');
  }
  if (!v.number.trim()) missing.push('NUMBER');
  if (!v.lines.length) missing.push('LINES');
  return missing;
}

export function invoiceViewFromQuick(
  input: QuickEntryInput,
  built: BuiltEntry,
  rates: readonly TaxRate[],
  parties: InvoiceParties,
): InvoiceView {
  const company: InvoiceParty = {
    name: parties.company.name,
    mf: mf(parties.company.matriculeFiscal),
    address: null,
  };
  const partner: InvoiceParty = parties.partner
    ? {
        name: parties.partner.name,
        mf: mf(parties.partner.matriculeFiscal),
        address: parties.partner.address,
      }
    : { name: input.partnerName?.trim() || null, mf: null, address: null };
  const sale = input.kind === 'sale';
  const label = (code: string | null | undefined) => {
    if (!code) return null;
    try {
      return rateFor(rates, code, input.date).label;
    } catch {
      return code;
    }
  };
  const t = built.totals;
  const withholding = Money.fromString(t.withholding);
  const lines = input.lines.map((l) => ({
    label: l.label?.trim() || parties.accountLabel(l.accountId) || '',
    quantity: null,
    unitPrice: null,
    ht: Money.fromString(l.ht).toString(),
    taxLabel: label(l.taxCode),
  }));
  const view = {
    source: 'quick' as const,
    title: 'Facture',
    number: input.reference,
    date: input.date,
    seller: sale ? company : partner,
    buyer: sale ? partner : company,
    lines,
    taxes: t.taxes.map((x) => ({ label: x.label, base: x.base, amount: x.amount })),
    otherTaxes: [],
    totalHt: t.ht,
    totalTva: t.tva,
    stamp: t.stamp,
    totalTtc: t.ttc,
    withholding: withholding.isZero()
      ? null
      : { label: label(input.rsCode) ?? 'Retenue à la source', amount: t.withholding },
    net: t.net,
    amountInWords: amountInWords(t.ttc),
    ttnRef: null,
    cev: null,
    signed: false,
    signingTime: null,
  };
  return { ...view, missing: missingMentions(view) };
}

/** TEIF document types (I-1x) as printed titles; anything else reads as an invoice. */
const TEIF_TITLES: Record<string, string> = {
  'I-11': 'Facture',
  'I-12': 'Facture d’avoir',
  'I-13': 'Note d’honoraires',
  'I-14': 'Décompte',
  'I-15': 'Facture export',
};

/** 1900 → "19 %", 1350 → "13,5 %". */
const percent = (bp: number) => `${String(bp / 100).replace('.', ',')} %`;

/**
 * An El Fatoora invoice as the supplier issued it: the supplier sells, the totals are the
 * printed ones (D3), the TTN validation marks are carried over.
 */
export function invoiceViewFromTeif(inv: TeifInvoice): InvoiceView {
  const party = (p: TeifInvoice['supplier']): InvoiceParty => ({
    name: p.name,
    mf: p.identifierType === 'I-01' ? mf(p.identifier) : p.identifier || null,
    address: p.address ?? null,
  });
  const view = {
    source: 'teif' as const,
    title: TEIF_TITLES[inv.documentType] ?? 'Facture',
    number: inv.number,
    date: inv.date,
    seller: party(inv.supplier),
    buyer: party(inv.buyer),
    lines: inv.lines.map((l) => ({
      label: l.label,
      quantity: l.quantity ?? null,
      unitPrice: l.unitPrice ?? null,
      ht: l.ht,
      taxLabel: `TVA ${percent(l.rateBp)}`,
    })),
    taxes: inv.taxes.map((t) => ({
      label: `TVA ${percent(t.rateBp)}`,
      base: t.base,
      amount: t.amount,
    })),
    otherTaxes: inv.otherTaxes.map((t) => ({
      name: `${t.name} ${percent(t.rateBp)}`,
      base: t.base,
      amount: t.amount,
    })),
    totalHt: inv.totalHt,
    totalTva: Money.sum(inv.taxes.map((t) => Money.fromString(t.amount))).toString(),
    stamp: inv.stamp,
    totalTtc: inv.totalTtc,
    withholding: null,
    net: inv.totalTtc,
    amountInWords: amountInWords(inv.totalTtc),
    ttnRef: inv.ttnRef,
    cev: inv.cev,
    signed: inv.signed,
    signingTime: inv.signingTime,
  };
  return { ...view, missing: missingMentions(view) };
}
