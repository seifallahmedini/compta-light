import { z } from 'zod';
import { parsePrintedAmount } from '../documents/suggest.js';
import { isValidIsoDate } from '../entries.js';
import { normalizeMf, validateMf } from '../matriculeFiscal.js';
import { Money } from '../money.js';
import type { Confidence, CertificateSuggestions } from '../schemas/documents.js';
import { TAX_RATES } from '../tax.js';

/**
 * What an AI model returns when reading a retenue à la source certificate that a customer gave
 * us: the customer withheld part of what it owed and certifies it. The payer is the customer
 * (the one who withheld). Amounts and the rate are strings as printed; code parses them and
 * checks that amount = base × rate, the model never does the arithmetic.
 */
const field = <T extends z.ZodTypeAny>(value: T, description: string) =>
  z
    .strictObject({
      value: value.nullable(),
      confidence: z.enum(['high', 'medium', 'low']),
      sourceText: z.string().describe('Le texte exact lu sur le document pour cette valeur'),
    })
    .describe(description);

export const RsCertificateReadingSchema = z.strictObject({
  payerName: field(z.string(), 'Nom de la société qui a effectué la retenue (le payeur)'),
  payerMf: field(z.string(), 'Matricule fiscal du payeur, ex. 1234567A/A/M/000'),
  date: field(z.string(), 'Date du certificat ou du paiement au format AAAA-MM-JJ'),
  reference: field(z.string(), 'Numéro du certificat tel qu’imprimé'),
  base: field(z.string(), 'Montant brut sur lequel la retenue est calculée, tel qu’imprimé'),
  rate: field(z.string(), 'Taux de la retenue en pourcentage, ex. 1,5 ou 3'),
  amount: field(z.string(), 'Montant de la retenue à la source, tel qu’imprimé'),
});
export type RsCertificateReading = z.infer<typeof RsCertificateReadingSchema>;

/** Older than this, a certificate being filed now is most likely misread. */
const MAX_AGE_YEARS = 6;
/** One millime of rounding between amount and base × rate is not a mismatch. */
const TOLERANCE = Money.fromString('0.001');

const KNOWN_RS_RATES = new Set(TAX_RATES.filter((r) => r.kind === 'RS').map((r) => r.rateBp));

export interface CheckedCertificate {
  suggestions: CertificateSuggestions;
  /** A value is missing or a check failed: worth a second reading, then a manual form. */
  failed: boolean;
}

const lower = (c: Confidence, worse: boolean): Confidence => (worse ? 'low' : c);

/** "1,5" or "1.5 %" → 150 basis points; null when it is not a percentage. */
function parseRateBp(printed: string): number | null {
  const m = parsePrintedAmount(printed.replace('%', '').trim());
  if (!m || m.isNegative()) return null;
  return Math.round(Number(m.toString()) * 100);
}

/**
 * Turns a model's reading of a certificate into suggestions, checked in code: amounts parsed to
 * millimes, amount = base × rate (to one millime), a well-formed payer matricule, a plausible
 * date, a rate that exists in the RS table. A failed check lowers the confidence; nothing is
 * corrected.
 */
export function checkCertificate(r: RsCertificateReading, today: string): CheckedCertificate {
  const s: CertificateSuggestions = {};
  const notes = new Set<NonNullable<CertificateSuggestions['notes']>[number]>();
  const put = (
    key: 'payerName' | 'payerMf' | 'date' | 'reference' | 'base' | 'rateBp' | 'amount',
    value: string,
    text: string,
    confidence: Confidence,
  ) => {
    s[key] = { value, text: text || value, confidence, source: 'ai' };
  };

  const name = r.payerName.value?.trim();
  if (name) put('payerName', name, r.payerName.sourceText, r.payerName.confidence);

  if (r.payerMf.value) {
    const mf = normalizeMf(r.payerMf.value);
    if (mf && !validateMf(mf)) put('payerMf', mf, r.payerMf.sourceText, r.payerMf.confidence);
    else notes.add('MF_INVALID');
  }

  const ref = r.reference.value?.trim();
  if (ref) put('reference', ref.slice(0, 60), r.reference.sourceText, r.reference.confidence);

  let dateBad = false;
  if (r.date.value && isValidIsoDate(r.date.value)) {
    const future = r.date.value > today;
    const oldest = `${Number(today.slice(0, 4)) - MAX_AGE_YEARS}${today.slice(4)}`;
    const implausible = r.date.value < oldest;
    if (future) notes.add('DATE_FUTURE');
    if (implausible) notes.add('DATE_IMPLAUSIBLE');
    dateBad = future || implausible;
    put('date', r.date.value, r.date.sourceText, lower(r.date.confidence, dateBad));
  }

  const base = r.base.value ? parsePrintedAmount(r.base.value) : null;
  const amount = r.amount.value ? parsePrintedAmount(r.amount.value) : null;
  const rateBp = r.rate.value ? parseRateBp(r.rate.value) : null;
  const unusual = rateBp !== null && !KNOWN_RS_RATES.has(rateBp);
  if (unusual) notes.add('UNUSUAL_RATE');

  let mismatch = false;
  if (base && amount && rateBp !== null) {
    const diff = base.percentOf(rateBp).sub(amount).abs();
    mismatch = diff.compare(TOLERANCE) === 1;
    if (mismatch) notes.add('AMOUNT_MISMATCH');
  }
  if (base) put('base', base.toString(), r.base.sourceText, lower(r.base.confidence, mismatch));
  if (rateBp !== null) {
    put(
      'rateBp',
      String(rateBp),
      r.rate.sourceText,
      lower(unusual ? 'medium' : r.rate.confidence, mismatch),
    );
  }
  if (amount) {
    put('amount', amount.toString(), r.amount.sourceText, lower(r.amount.confidence, mismatch));
  }

  if (notes.size) s.notes = [...notes];
  const incomplete = !base || !amount || rateBp === null;
  return {
    suggestions: s,
    failed: incomplete || mismatch || dateBad || s.amount?.confidence === 'low',
  };
}
