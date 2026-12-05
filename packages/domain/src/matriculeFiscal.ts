/**
 * Tunisian matricule fiscal (TEIF guide §5.2.1.1): 7 digits, a control letter (A–Z except
 * I, O, U), a VAT code, a category code and a 3-digit establishment number.
 * Printed as "1234567A/A/M/000"; stored canonical, without separators: "1234567AAM000".
 */
export type MfError = 'MF_FORMAT' | 'MF_ESTABLISHMENT';

const PATTERN = /^(\d{1,7})([A-HJ-NP-TV-Z])([ABDFNP])([CMNPE])(\d{3})$/;

/** Upper case, separators removed, short numbers left-padded to 7 digits. Null if not an MF. */
export function normalizeMf(input: string): string | null {
  const compact = input.toUpperCase().replace(/[\s/.-]/g, '');
  const m = PATTERN.exec(compact);
  if (!m) return null;
  return `${m[1]!.padStart(7, '0')}${m[2]}${m[3]}${m[4]}${m[5]}`;
}

export function validateMf(input: string): MfError | null {
  const mf = normalizeMf(input);
  if (!mf) return 'MF_FORMAT';
  // A secondary establishment (number other than 000) has category E, and only then.
  const category = mf[9];
  const establishment = mf.slice(10);
  if ((establishment !== '000') !== (category === 'E')) return 'MF_ESTABLISHMENT';
  return null;
}

/** "1234567AAM000" → "1234567A/A/M/000". */
export function formatMf(canonical: string): string {
  return `${canonical.slice(0, 8)}/${canonical[8]}/${canonical[9]}/${canonical.slice(10)}`;
}

export const sameMf = (a: string, b: string) => {
  const x = normalizeMf(a);
  return x !== null && x === normalizeMf(b);
};
