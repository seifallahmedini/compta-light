import { describe, expect, it } from 'vitest';
import { InvalidMoney, Money } from './money.js';

describe('Money', () => {
  it('U-002-01 parses a string with 3 decimals into millimes', () => {
    expect(Money.fromString('1234.567').millimes).toBe(1234567n);
  });

  it('U-002-02 parses a string with fewer decimals', () => {
    expect(Money.fromString('12.5').millimes).toBe(12500n);
    expect(Money.fromString('7').millimes).toBe(7000n);
  });

  it('U-002-03 rejects more than 3 decimals', () => {
    expect(() => Money.fromString('1.2345')).toThrow(InvalidMoney);
  });

  it('U-002-04 rejects non-numeric strings and numbers', () => {
    expect(() => Money.fromString('abc')).toThrow(InvalidMoney);
    expect(() => Money.fromString('')).toThrow(InvalidMoney);
    expect(() => Money.fromString('1,5')).toThrow(InvalidMoney);
    // @ts-expect-error numbers are not accepted at compile time
    expect(() => Money.fromString(0.1)).toThrow(InvalidMoney);
  });

  it('U-002-05 adds exactly', () => {
    expect(Money.fromString('0.100').add(Money.fromString('0.200')).toString()).toBe('0.300');
    expect(Money.fromString('10').sub(Money.fromString('0.001')).toString()).toBe('9.999');
  });

  it('U-002-06 takes a percentage with half-up rounding to the millime', () => {
    expect(Money.fromString('1000.005').percentOf(1900).toString()).toBe('190.001');
    expect(Money.fromString('60852.101').percentOf(1900).toString()).toBe('11561.899');
    expect(Money.fromString('0.002').percentOf(2500).toString()).toBe('0.001'); // 0.0005 -> 0.001
    expect(Money.fromString('-0.002').percentOf(2500).toString()).toBe('-0.001'); // away from zero
  });

  it('U-002-07 handles negative values, neg() and -0', () => {
    expect(Money.fromString('-5.000').neg().toString()).toBe('5.000');
    expect(Money.fromString('-0.000').toString()).toBe('0.000');
    expect(Money.fromString('-0.000').isZero()).toBe(true);
    expect(Money.fromString('-1.5').toString()).toBe('-1.500');
    expect(Money.fromString('3').compare(Money.fromString('2.999'))).toBe(1);
    expect(Money.zero().equals(Money.fromMillimes(0n))).toBe(true);
  });

  it('U-002-08 formats in French', () => {
    expect(Money.fromString('1234567.891').format()).toBe('1 234 567,891 DT');
    expect(Money.fromString('-12.5').format()).toBe('-12,500 DT');
    expect(Money.fromString('999').format()).toBe('999,000 DT');
  });

  it('parses amounts as typed in French', () => {
    expect(Money.parseInput('1 234,5')?.toString()).toBe('1234.500');
    expect(Money.parseInput('1\u202f234,567 DT')?.toString()).toBe('1234.567');
    expect(Money.parseInput('1234.5')?.toString()).toBe('1234.500');
    expect(Money.parseInput('1.234,50')?.toString()).toBe('1234.500');
    expect(Money.parseInput('')).toBeNull();
    expect(Money.parseInput('abc')).toBeNull();
    expect(Money.parseInput('1,2345')).toBeNull();
  });

  it('serialises to JSON as a string', () => {
    expect(JSON.stringify({ a: Money.fromString('1.5') })).toBe('{"a":"1.500"}');
  });

  it('round-trips very large amounts', () => {
    expect(Money.fromString('999999999999999.999').toString()).toBe('999999999999999.999');
  });
});
