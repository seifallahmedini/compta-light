import { describe, expect, it } from 'vitest';
import { Money } from './money.js';
import { computeTax, rateFor, TAX_RATES, TaxError, type TaxRate } from './tax.js';

describe('tax rates', () => {
  it('U-020-01 finds the rate in force on a date', () => {
    expect(rateFor(TAX_RATES, 'TVA19', '2026-06-01').rateBp).toBe(1900);
  });

  it('U-020-02 honours validity boundaries and picks the next version', () => {
    const rates: TaxRate[] = [
      {
        code: 'X',
        kind: 'TVA',
        rateBp: 1800,
        label: 'old',
        base: 'HT',
        validFrom: '2010-01-01',
        validTo: '2017-12-31',
      },
      {
        code: 'X',
        kind: 'TVA',
        rateBp: 1900,
        label: 'new',
        base: 'HT',
        validFrom: '2018-01-01',
        validTo: null,
      },
    ];
    expect(rateFor(rates, 'X', '2017-12-31').rateBp).toBe(1800);
    expect(rateFor(rates, 'X', '2018-01-01').rateBp).toBe(1900);
    expect(() => rateFor(rates, 'X', '2009-12-31')).toThrow(TaxError);
  });

  it('U-020-03 rounds a TVA line to the millime', () => {
    expect(computeTax(Money.fromString('60852.101'), 1900).toString()).toBe('11561.899');
    expect(computeTax(Money.fromString('0.005'), 1000).toString()).toBe('0.001');
  });

  it('U-020-04 0 % and exempt give no tax but keep their base', () => {
    for (const code of ['TVA0', 'EXO']) {
      const rate = rateFor(TAX_RATES, code, '2026-01-01');
      expect(computeTax(Money.fromString('535'), rate.rateBp).toString()).toBe('0.000');
    }
  });

  it('U-020-05 an unknown code is RATE_NOT_FOUND', () => {
    try {
      rateFor(TAX_RATES, 'TVA21', '2026-01-01');
      expect.unreachable();
    } catch (e) {
      expect((e as TaxError).code).toBe('RATE_NOT_FOUND');
    }
  });

  it('codes are unique per validity start and RS rates apply on TTC', () => {
    const keys = TAX_RATES.map((r) => `${r.code}@${r.validFrom}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(TAX_RATES.filter((r) => r.kind === 'RS').every((r) => r.base === 'TTC')).toBe(true);
  });
});
