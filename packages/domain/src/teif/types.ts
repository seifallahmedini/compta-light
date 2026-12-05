/** A supplier invoice read from a TEIF (El Fatoora) file, amounts as millime strings. */
export interface TeifInvoice {
  version: string;
  /** I-11 invoice, I-12 credit note, I-13 fee note… (raw TEIF code). */
  documentType: string;
  number: string;
  /** Issue date, ISO. */
  date: string;
  supplier: TeifParty;
  buyer: TeifParty;
  lines: TeifLine[];
  /** TVA by rate, from the invoice's tax summary. */
  taxes: { code: string; rateBp: number; base: string; amount: string }[];
  /** Other taxes (FODEC…): name, rate and amount as printed. */
  otherTaxes: { name: string; rateBp: number; base: string | null; amount: string }[];
  stamp: string;
  totalHt: string;
  totalTtc: string;
  /** The TTN validation reference, present once El Fatoora accepted the invoice. */
  ttnRef: string | null;
  signed: boolean;
}

export interface TeifParty {
  /** Canonical matricule fiscal when the identifier type is I-01, else the raw identifier. */
  identifier: string;
  identifierType: string;
  name: string | null;
}

export interface TeifLine {
  label: string;
  ht: string;
  /** Our TVA code for the line's rate (TVA19, TVA13, TVA7, TVA0). */
  taxCode: string;
  rateBp: number;
}

export type TeifErrorCode =
  | 'TEIF_INVALID'
  | 'TEIF_UNSUPPORTED_VERSION'
  | 'TEIF_TOTALS_MISMATCH'
  | 'TEIF_UNSUPPORTED_DOCUMENT'
  | 'TEIF_WRONG_BUYER';

export class TeifError extends Error {
  constructor(
    readonly code: TeifErrorCode,
    message: string,
    readonly details: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'TeifError';
  }
}
