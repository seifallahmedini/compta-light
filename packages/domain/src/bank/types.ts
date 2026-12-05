/** A piece of text on a statement page, as a PDF reader gives it (origin bottom-left). */
export interface TextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  page: number;
}

export interface StatementLine {
  date: string;
  valueDate: string | null;
  label: string;
  reference: string | null;
  /** Signed, in the account's currency: positive = money in (credit), negative = money out. */
  amount: string;
}

export interface BankStatement {
  bank: 'BIAT';
  accountNumber: string | null;
  iban: string | null;
  rib: string | null;
  currency: string;
  periodFrom: string | null;
  periodTo: string | null;
  holder: string | null;
  /** Signed balances (positive = in credit, the usual case). */
  openingBalance: string;
  closingBalance: string;
  lines: StatementLine[];
}

export type BankErrorCode =
  'BANK_UNKNOWN_FORMAT' | 'BANK_BALANCE_MISMATCH' | 'BANK_UNREADABLE_LINE';

export class BankStatementError extends Error {
  constructor(
    readonly code: BankErrorCode,
    message: string,
    readonly details: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'BankStatementError';
  }
}
