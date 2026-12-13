import { z } from 'zod';
import { parsePrintedAmount } from '../documents/suggest.js';
import { isValidIsoDate } from '../entries.js';
import { normalizeMf, validateMf } from '../matriculeFiscal.js';
import { Money } from '../money.js';
import type { Confidence, DocumentSuggestions } from '../schemas/documents.js';

/**
 * What an AI model returns when reading a receipt or an invoice. Every value comes with how
 * sure the model is and the text it read it from. Amounts are strings as printed ("1.234,500"):
 * code turns them into millimes, never the model. The schema is strict (no extra keys), as
 * structured outputs require.
 */
const field = <T extends z.ZodTypeAny>(value: T, description: string) =>
  z
    .strictObject({
      value: value.nullable(),
      confidence: z.enum(['high', 'medium', 'low']),
      sourceText: z.string().describe('Le texte exact lu sur le document pour cette valeur'),
    })
    .describe(description);

export const AiReadingSchema = z.strictObject({
  documentType: z.enum(['invoice', 'receipt', 'credit_note', 'other']),
  supplierNamePrinted: field(z.string(), 'Nom du fournisseur tel qu’imprimé (toute écriture)'),
  supplierNameLatin: field(z.string(), 'Nom du fournisseur en lettres latines'),
  supplierMf: field(z.string(), 'Matricule fiscal du fournisseur, ex. 1234567A/A/M/000'),
  clientName: field(
    z.string(),
    'Nom du client destinataire (« Facturé à », « Client », « Bill to »)',
  ),
  clientMf: field(z.string(), 'Matricule fiscal ou identifiant fiscal du client, s’il est imprimé'),
  date: field(z.string(), 'Date du document au format AAAA-MM-JJ'),
  number: field(z.string(), 'Numéro de facture ou de ticket, tel qu’imprimé'),
  currency: field(
    z.string(),
    'Code ISO de la devise des montants : TND pour les dinars (DT), sinon USD, EUR…',
  ),
  rates: z
    .array(
      z.strictObject({
        ratePercent: z.string().describe('Taux de TVA en pourcentage, ex. 19'),
        base: z.string().describe('Base hors taxes de ce taux, telle qu’imprimée'),
        tva: z.string().describe('Montant de TVA de ce taux, tel qu’imprimé'),
      }),
    )
    .describe('Une ligne par taux de TVA présent sur le document'),
  totalHt: field(z.string(), 'Total hors taxes tel qu’imprimé'),
  totalTva: field(z.string(), 'Total de la TVA tel qu’imprimé'),
  stamp: field(z.string(), 'Droit de timbre tel qu’imprimé (1,000 en général)'),
  totalTtc: field(z.string(), 'Total à payer TTC tel qu’imprimé'),
});
export type AiReading = z.infer<typeof AiReadingSchema>;

const RATE_CODES: Record<string, string> = {
  '19': 'TVA19',
  '13': 'TVA13',
  '7': 'TVA7',
  '0': 'TVA0',
};
/** The control letter of a matricule fiscal is never I, O or U. */
const MF_CONTROL = /^\d{7}[A-HJ-NP-TV-Z]/;
/** Older than this, a date on a receipt being booked now is most likely misread. */
const MAX_AGE_YEARS = 6;

export interface CheckedReading {
  suggestions: DocumentSuggestions;
  /** A check failed or the total is missing or unsure: worth a second reading. */
  failed: boolean;
}

const lower = (c: Confidence, worse: boolean): Confidence => (worse ? 'low' : c);

/**
 * Turns a model's reading into suggestions, checked in code: amounts parsed to millimes, totals
 * that add up (HT + TVA + stamp = TTC), known TVA rates, a plausible date, a well-formed
 * matricule fiscal. A failed check lowers the value's confidence; nothing is corrected.
 * When the issuer's matricule is the company's own, the document is a sale and the partner is
 * the client. A currency other than the dinar is flagged.
 */
export function checkReading(r: AiReading, today: string, companyMf = ''): CheckedReading {
  const s: DocumentSuggestions = {};
  const notes = new Set<NonNullable<DocumentSuggestions['notes']>[number]>();
  const put = (
    key:
      | 'partnerName'
      | 'partnerMf'
      | 'date'
      | 'reference'
      | 'totalTtc'
      | 'totalHt'
      | 'tva'
      | 'taxCode'
      | 'direction'
      | 'currency',
    value: string,
    text: string,
    confidence: Confidence,
  ) => {
    s[key] = { value, text: text || value, confidence, source: 'ai' };
  };
  const amount = (v: string | null) => (v ? parsePrintedAmount(v) : null);

  // Who issued it: our own matricule as the issuer means we sold, and the partner is the client.
  const ours = normalizeMf(companyMf);
  const issuerMf = r.supplierMf.value ? normalizeMf(r.supplierMf.value) : null;
  const sale = Boolean(ours && issuerMf === ours);
  put(
    'direction',
    sale ? 'sale' : 'purchase',
    sale ? r.supplierMf.sourceText : '',
    sale ? r.supplierMf.confidence : 'medium',
  );

  // Partner: the supplier, or the client of our own invoice.
  const latin = (sale ? r.clientName : r.supplierNameLatin).value?.trim();
  const printed = (sale ? r.clientName : r.supplierNamePrinted).value?.trim();
  if (latin || printed) {
    const use = sale ? r.clientName : latin ? r.supplierNameLatin : r.supplierNamePrinted;
    put('partnerName', (latin ?? printed)!, printed ?? use.sourceText, use.confidence);
  }
  const partnerMf = sale ? r.clientMf : r.supplierMf;
  if (partnerMf.value) {
    const mf = normalizeMf(partnerMf.value);
    if (mf && !validateMf(mf) && MF_CONTROL.test(mf)) {
      put('partnerMf', mf, partnerMf.sourceText, partnerMf.confidence);
    } else if (!sale) notes.add('MF_INVALID');
  }

  // Currency: the dinar is the default; anything else is flagged.
  const currency = r.currency.value?.trim().toUpperCase();
  if (currency && !['TND', 'DT', 'TD'].includes(currency)) {
    put('currency', currency, r.currency.sourceText, r.currency.confidence);
    notes.add('FOREIGN_CURRENCY');
  }
  if (r.number.value?.trim()) {
    put('reference', r.number.value.trim().slice(0, 60), r.number.sourceText, r.number.confidence);
  }

  // Date
  if (r.date.value && isValidIsoDate(r.date.value)) {
    const future = r.date.value > today;
    const oldest = `${Number(today.slice(0, 4)) - MAX_AGE_YEARS}${today.slice(4)}`;
    const implausible = r.date.value < oldest;
    if (future) notes.add('DATE_FUTURE');
    if (implausible) notes.add('DATE_IMPLAUSIBLE');
    put('date', r.date.value, r.date.sourceText, lower(r.date.confidence, future || implausible));
  }

  // Rates
  let rateFailed = false;
  const codes = [
    ...new Set(
      r.rates.map((x) => RATE_CODES[x.ratePercent.replace(',', '.').replace(/\.0+$/, '').trim()]),
    ),
  ];
  if (codes.includes(undefined)) {
    notes.add('UNKNOWN_RATE');
    rateFailed = true;
  } else if (codes.length > 1) {
    notes.add('MIXED_RATES');
  } else if (codes.length === 1) {
    put('taxCode', codes[0]!, r.rates.map((x) => `${x.ratePercent} %`).join(', '), 'high');
  }

  // Totals
  const ht = amount(r.totalHt.value);
  const tva = amount(r.totalTva.value);
  const stamp = amount(r.stamp.value) ?? Money.zero();
  const ttc = amount(r.totalTtc.value);
  let mismatch = false;
  if (ht && tva && ttc) {
    const sum = ht.add(tva);
    if (ttc.equals(sum.add(stamp)) && !stamp.isZero()) notes.add('TOTALS_WITH_STAMP');
    else if (!ttc.equals(sum)) {
      if (ttc.equals(sum.add(Money.fromString('1')))) notes.add('TOTALS_WITH_STAMP');
      else {
        notes.add('TOTALS_MISMATCH');
        mismatch = true;
      }
    }
  }
  if (ht)
    put('totalHt', ht.toString(), r.totalHt.sourceText, lower(r.totalHt.confidence, mismatch));
  if (tva)
    put('tva', tva.toString(), r.totalTva.sourceText, lower(r.totalTva.confidence, mismatch));
  if (ttc)
    put('totalTtc', ttc.toString(), r.totalTtc.sourceText, lower(r.totalTtc.confidence, mismatch));

  if (notes.size) s.notes = [...notes];
  const totalUnsure = !s.totalTtc || s.totalTtc.confidence === 'low';
  return {
    suggestions: s,
    failed:
      totalUnsure ||
      rateFailed ||
      notes.has('TOTALS_MISMATCH') ||
      notes.has('DATE_FUTURE') ||
      notes.has('DATE_IMPLAUSIBLE'),
  };
}

/**
 * Merges an AI reading into what the text layer already gave: exact text-layer values stay,
 * the AI fills the rest. The partner's name is the exception: on the text layer it is a guess
 * from the first lines, while the model reads the layout, so the AI's name wins. A sale seen by
 * either side stays a sale, unless the model read another company's matricule as the issuer's:
 * then it is that company's invoice to us, a purchase. Notes are joined.
 */
export function mergeSuggestions(
  text: DocumentSuggestions,
  ai: DocumentSuggestions,
): DocumentSuggestions {
  const merged: DocumentSuggestions = { ...ai, ...stripNotes(text) };
  if (ai.partnerName) merged.partnerName = ai.partnerName;
  // On a purchase, the AI's partner matricule is the issuer's, checked as well-formed.
  if (ai.direction?.value === 'purchase' && ai.partnerMf) merged.direction = ai.direction;
  else if (text.direction?.value === 'sale' || ai.direction?.value === 'sale') {
    merged.direction = text.direction?.value === 'sale' ? text.direction : ai.direction;
  }
  const notes = [...new Set([...(text.notes ?? []), ...(ai.notes ?? [])])];
  if (notes.length) merged.notes = notes;
  else delete merged.notes;
  if (text.ai) merged.ai = text.ai;
  return merged;
}

function stripNotes(s: DocumentSuggestions): DocumentSuggestions {
  const { notes: _n, ai: _a, ...rest } = s;
  return rest;
}
