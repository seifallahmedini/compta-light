import { describe, expect, it } from 'vitest';
import { formatMf, normalizeMf, sameMf, validateMf } from './matriculeFiscal.js';

describe('matricule fiscal', () => {
  it('U-021-01 accepts the printed and compact forms and normalises them', () => {
    expect(validateMf('1234567R/A/M/000')).toBeNull();
    expect(normalizeMf(' 1234567r / a / m / 000 ')).toBe('1234567RAM000');
    expect(normalizeMf('123456A/P/C/000')).toBe('0123456APC000');
    expect(formatMf('1234567RAM000')).toBe('1234567R/A/M/000');
  });

  it('U-021-02 rejects wrong length, forbidden letters and bad codes', () => {
    expect(validateMf('12345678RAM000')).toBe('MF_FORMAT');
    expect(validateMf('1234567IAM000')).toBe('MF_FORMAT'); // I is not a control letter
    expect(validateMf('1234567RXM000')).toBe('MF_FORMAT'); // X is not a VAT code
    expect(validateMf('1234567RAZ000')).toBe('MF_FORMAT'); // Z is not a category
    expect(validateMf('1234567RAM00')).toBe('MF_FORMAT');
    expect(validateMf('')).toBe('MF_FORMAT');
  });

  it('a secondary establishment has category E and a number other than 000', () => {
    expect(validateMf('1234567RAE001')).toBeNull();
    expect(validateMf('1234567RAM001')).toBe('MF_ESTABLISHMENT');
    expect(validateMf('1234567RAE000')).toBe('MF_ESTABLISHMENT');
  });

  it('U-021-03 two spellings of the same MF are equal', () => {
    expect(sameMf('1234567r/a/m/000', '1234567RAM000')).toBe(true);
    expect(sameMf('1234567RAM000', '1234567RAP000')).toBe(false);
  });
});
