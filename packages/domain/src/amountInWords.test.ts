import { describe, expect, it } from 'vitest';
import { amountInWords } from './amountInWords.js';
import { Money } from './money.js';

describe('amountInWords', () => {
  it('U-101 whole dinars', () => {
    expect(amountInWords('1.000')).toBe('un dinar');
    expect(amountInWords('21.000')).toBe('vingt et un dinars');
    expect(amountInWords('80.000')).toBe('quatre-vingts dinars');
    expect(amountInWords('200.000')).toBe('deux cents dinars');
  });

  it('U-102 dinars and millimes', () => {
    expect(amountInWords('1203.500')).toBe('mille deux cent trois dinars et cinq cents millimes');
  });

  it('U-103 millimes only, singular', () => {
    expect(amountInWords('0.001')).toBe('zéro dinar et un millime');
    expect(amountInWords('0.250')).toBe('zéro dinar et deux cent cinquante millimes');
  });

  it('U-104 large amounts', () => {
    expect(amountInWords('72950.000')).toBe('soixante-douze mille neuf cent cinquante dinars');
    expect(amountInWords('1000000.000')).toBe('un million de dinars');
    expect(amountInWords('2000000.000')).toBe('deux millions de dinars');
    expect(amountInWords('2300000.000')).toBe('deux millions trois cent mille dinars');
    expect(amountInWords('999999999.999')).toBe(
      'neuf cent quatre-vingt-dix-neuf millions neuf cent quatre-vingt-dix-neuf mille neuf cent quatre-vingt-dix-neuf dinars et neuf cent quatre-vingt-dix-neuf millimes',
    );
  });

  it('U-105 French rules', () => {
    const w = (n: number) => amountInWords(`${n}.000`).replace(/ dinars?$/, '');
    expect(w(71)).toBe('soixante et onze');
    expect(w(81)).toBe('quatre-vingt-un');
    expect(w(91)).toBe('quatre-vingt-onze');
    expect(w(180)).toBe('cent quatre-vingts');
    expect(w(1000)).toBe('mille');
    expect(w(2080)).toBe('deux mille quatre-vingts');
    expect(w(17)).toBe('dix-sept');
    expect(w(101)).toBe('cent un');
    expect(w(300)).toBe('trois cents');
    expect(w(301)).toBe('trois cent un');
  });

  it('U-106 negative and zero', () => {
    expect(amountInWords('-5.000')).toBe('moins cinq dinars');
    expect(amountInWords('0.000')).toBe('zéro dinar');
    expect(amountInWords(Money.fromString('1191'))).toBe('mille cent quatre-vingt-onze dinars');
  });
});
