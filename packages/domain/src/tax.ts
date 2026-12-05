import { z } from 'zod';
import { Money } from './money.js';

/**
 * Tax rates are data, not code: each rate has a validity window so a law change adds a row
 * instead of rewriting history. Rates are in basis points (19 % = 1900).
 */
export type TaxKind = 'TVA' | 'RS';
/** What a withholding is computed on: the amount excluding VAT, or including it. */
export type TaxBase = 'HT' | 'TTC';

export const TaxRateSchema = z.object({
  code: z.string(),
  kind: z.enum(['TVA', 'RS']),
  rateBp: z.number().int().min(0).max(10000),
  label: z.string(),
  base: z.enum(['HT', 'TTC']),
  validFrom: z.string(),
  validTo: z.string().nullable(),
});
export type TaxRate = z.infer<typeof TaxRateSchema>;

export class TaxError extends Error {
  constructor(
    readonly code: 'RATE_NOT_FOUND',
    message: string,
  ) {
    super(message);
    this.name = 'TaxError';
  }
}

/**
 * Seed rates. TVA: Code de la TVA art. 7 (19 / 13 / 7 % since the 2018 finance law).
 * RS: Code de l'IRPP et de l'IS art. 52, as set by the 2021 finance law and unchanged by the
 * 2026 one. RS is computed on the amount paid including VAT (TTC). The accountant confirms
 * these (open question 3); adding or ending a rate is a new row, never an edit.
 */
export const TAX_RATES: TaxRate[] = [
  {
    code: 'TVA19',
    kind: 'TVA',
    rateBp: 1900,
    label: 'TVA 19 %',
    base: 'HT',
    validFrom: '2018-01-01',
    validTo: null,
  },
  {
    code: 'TVA13',
    kind: 'TVA',
    rateBp: 1300,
    label: 'TVA 13 %',
    base: 'HT',
    validFrom: '2018-01-01',
    validTo: null,
  },
  {
    code: 'TVA7',
    kind: 'TVA',
    rateBp: 700,
    label: 'TVA 7 %',
    base: 'HT',
    validFrom: '2018-01-01',
    validTo: null,
  },
  {
    code: 'TVA0',
    kind: 'TVA',
    rateBp: 0,
    label: 'TVA 0 % (débours, hors champ)',
    base: 'HT',
    validFrom: '2000-01-01',
    validTo: null,
  },
  {
    code: 'EXO',
    kind: 'TVA',
    rateBp: 0,
    label: 'Exonéré de TVA',
    base: 'HT',
    validFrom: '2000-01-01',
    validTo: null,
  },
  {
    code: 'RS_HON_3',
    kind: 'RS',
    rateBp: 300,
    label: 'Honoraires : sociétés et régime réel (3 %)',
    base: 'TTC',
    validFrom: '2021-01-01',
    validTo: null,
  },
  {
    code: 'RS_HON_10',
    kind: 'RS',
    rateBp: 1000,
    label: 'Honoraires : régime forfaitaire (10 %)',
    base: 'TTC',
    validFrom: '2021-01-01',
    validTo: null,
  },
  {
    code: 'RS_COM_10',
    kind: 'RS',
    rateBp: 1000,
    label: 'Commissions, courtages, activités non commerciales (10 %)',
    base: 'TTC',
    validFrom: '2021-01-01',
    validTo: null,
  },
  {
    code: 'RS_LOY_10',
    kind: 'RS',
    rateBp: 1000,
    label: 'Loyers d’immeubles et de fonds de commerce (10 %)',
    base: 'TTC',
    validFrom: '2021-01-01',
    validTo: null,
  },
  {
    code: 'RS_LOY_HOT_5',
    kind: 'RS',
    rateBp: 500,
    label: 'Loyers d’hôtels (5 %)',
    base: 'TTC',
    validFrom: '2021-01-01',
    validTo: null,
  },
  {
    code: 'RS_ACH_1',
    kind: 'RS',
    rateBp: 100,
    label: 'Achats > 1 000 DT TTC : fournisseur société au taux d’IS de droit commun (1 %)',
    base: 'TTC',
    validFrom: '2021-01-01',
    validTo: null,
  },
  {
    code: 'RS_ACH_15',
    kind: 'RS',
    rateBp: 150,
    label: 'Achats > 1 000 DT TTC : fournisseur personne physique ou IS à 35 % (1,5 %)',
    base: 'TTC',
    validFrom: '2021-01-01',
    validTo: null,
  },
  {
    code: 'RS_ACH_05',
    kind: 'RS',
    rateBp: 50,
    label: 'Achats > 1 000 DT TTC : fournisseur à l’IS de 10 % (0,5 %)',
    base: 'TTC',
    validFrom: '2021-01-01',
    validTo: null,
  },
  {
    code: 'RS_ART_5',
    kind: 'RS',
    rateBp: 500,
    label: 'Artistes et droits d’auteur (5 %)',
    base: 'TTC',
    validFrom: '2021-01-01',
    validTo: null,
  },
];

/** The default timbre fiscal on an invoice, in dinars. */
export const STAMP_DUTY = '1.000';

/** The rate version in force on `date` (ISO), or RATE_NOT_FOUND. */
export function rateFor(rates: readonly TaxRate[], code: string, date: string): TaxRate {
  const found = rates.find(
    (r) => r.code === code && r.validFrom <= date && (r.validTo === null || date <= r.validTo),
  );
  if (!found) throw new TaxError('RATE_NOT_FOUND', `Taux ${code} introuvable au ${date}`);
  return found;
}

/** Tax on a base, rounded to the millime (half away from zero). */
export function computeTax(base: Money, rateBp: number): Money {
  return base.percentOf(rateBp);
}
