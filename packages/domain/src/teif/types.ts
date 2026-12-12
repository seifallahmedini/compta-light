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
  /** When TTN validated it (I-37, ISO date and time), with the reference. */
  referenceDate: string | null;
  /** The "cachet électronique visible": TTN's QR code, a base64 PNG (null if absent or not a PNG). */
  cev: string | null;
  signed: boolean;
  /** XAdES signing time, when the signature carries one. */
  signingTime: string | null;
}

export interface TeifParty {
  /** Canonical matricule fiscal when the identifier type is I-01, else the raw identifier. */
  identifier: string;
  identifierType: string;
  name: string | null;
  /** Address lines as printed, joined; absent when the file has none. */
  address?: string;
}

export interface TeifLine {
  label: string;
  ht: string;
  /** Our TVA code for the line's rate (TVA19, TVA13, TVA7, TVA0). */
  taxCode: string;
  rateBp: number;
  /** Quantity as printed ("2.5"), and the unit price HT (I-183), when the file has them. */
  quantity?: string;
  unitPrice?: string;
}

export type TeifErrorCode =
  | 'TEIF_INVALID'
  | 'TEIF_UNSUPPORTED_VERSION'
  | 'TEIF_TOTALS_MISMATCH'
  | 'TEIF_UNSUPPORTED_DOCUMENT'
  | 'TEIF_WRONG_BUYER'
  | 'TEIF_NOT_OURS';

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
