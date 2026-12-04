import { describe, expect, it } from 'vitest';
import {
  accountClass,
  isValidAccountCode,
  normalBalance,
  parentOf,
  validateAccountCode,
  validateChildCode,
} from './accounts.js';

describe('SCE account codes', () => {
  it('U-009-01 accepts valid codes', () => {
    expect(isValidAccountCode('411')).toBe(true);
    expect(isValidAccountCode('5321')).toBe(true);
    expect(isValidAccountCode('10')).toBe(true);
  });

  it('U-009-02 rejects classes outside 1–7', () => {
    expect(validateAccountCode('811')).toBe('INVALID_CLASS');
    expect(validateAccountCode('011')).toBe('INVALID_CLASS');
    expect(validateAccountCode('911')).toBe('INVALID_CLASS');
  });

  it('U-009-03 rejects non-digits and bad lengths', () => {
    expect(validateAccountCode('41A')).toBe('NOT_DIGITS');
    expect(validateAccountCode('4')).toBe('BAD_LENGTH');
    expect(validateAccountCode('12345678901')).toBe('BAD_LENGTH');
    expect(validateAccountCode(' 411')).toBe('NOT_DIGITS');
  });

  it('U-009-04 derives the class from the code', () => {
    expect(accountClass('6061')).toBe(6);
    expect(accountClass('101')).toBe(1);
  });

  it('U-009-05 derives the parent code', () => {
    expect(parentOf('4111')).toBe('411');
    expect(parentOf('41')).toBeNull();
  });

  it('U-009-06 gives the normal balance side per class', () => {
    expect(normalBalance('6061')).toBe('debit');
    expect(normalBalance('706')).toBe('credit');
    expect(normalBalance('21')).toBe('debit');
    expect(normalBalance('101')).toBe('credit');
    expect(normalBalance('532')).toBe('debit');
  });
});

describe('sub-account codes', () => {
  it('must extend the parent code', () => {
    expect(validateChildCode('5321', '53211')).toBeNull();
    expect(validateChildCode('5321', '532101')).toBeNull();
    expect(validateChildCode('5321', '5321')).toBe('NOT_UNDER_PARENT');
    expect(validateChildCode('5321', '5331')).toBe('NOT_UNDER_PARENT');
    expect(validateChildCode('5321', '5321A')).toBe('NOT_DIGITS');
  });
});
