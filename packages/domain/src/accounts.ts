/**
 * SCE chart of accounts rules (loi 96-112): 7 classes, decimal codes.
 * 1 capitaux propres et passifs non courants · 2 actifs non courants · 3 stocks
 * 4 tiers · 5 financiers · 6 charges · 7 produits
 */
export type AccountClass = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type AccountCodeError = 'NOT_DIGITS' | 'BAD_LENGTH' | 'INVALID_CLASS';
export type BalanceSide = 'debit' | 'credit';

export const ACCOUNT_CODE_MIN = 2;
export const ACCOUNT_CODE_MAX = 10;

export function validateAccountCode(code: string): AccountCodeError | null {
  if (!/^\d+$/.test(code)) return 'NOT_DIGITS';
  if (code.length < ACCOUNT_CODE_MIN || code.length > ACCOUNT_CODE_MAX) return 'BAD_LENGTH';
  const first = Number(code[0]);
  if (first < 1 || first > 7) return 'INVALID_CLASS';
  return null;
}

export function isValidAccountCode(code: string): boolean {
  return validateAccountCode(code) === null;
}

export function accountClass(code: string): AccountClass {
  const error = validateAccountCode(code);
  if (error) throw new Error(`Invalid account code ${code}: ${error}`);
  return Number(code[0]) as AccountClass;
}

/** The code one level up, or null for a two-digit (top-level) account. */
export function parentOf(code: string): string | null {
  return code.length > ACCOUNT_CODE_MIN ? code.slice(0, -1) : null;
}

/**
 * The side on which the account normally carries its balance.
 * Classes 1 and 7 are credit by nature; 2, 3, 5 and 6 debit; class 4 (tiers) varies by account,
 * so it follows the most common case (receivables) and reports treat 4 by its actual sign.
 */
export function normalBalance(code: string): BalanceSide {
  const cls = accountClass(code);
  return cls === 1 || cls === 7 ? 'credit' : 'debit';
}

export type ChildCodeError = AccountCodeError | 'NOT_UNDER_PARENT';

/** A sub-account's code extends its parent's code with one or more digits, e.g. 5321 → 53211. */
export function validateChildCode(parentCode: string, code: string): ChildCodeError | null {
  const error = validateAccountCode(code);
  if (error) return error;
  if (!code.startsWith(parentCode) || code.length <= parentCode.length) return 'NOT_UNDER_PARENT';
  return null;
}
