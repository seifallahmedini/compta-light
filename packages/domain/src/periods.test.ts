import { describe, expect, it } from 'vitest';
import { findPeriod, monthlyPeriods } from './periods.js';

describe('fiscal periods', () => {
  it('U-012-01 a fiscal year has 12 monthly periods with correct bounds', () => {
    const periods = monthlyPeriods(2027);
    expect(periods).toHaveLength(12);
    expect(periods[0]).toEqual({ month: 1, startDate: '2027-01-01', endDate: '2027-01-31' });
    expect(periods[1]).toEqual({ month: 2, startDate: '2027-02-01', endDate: '2027-02-28' });
    expect(periods[3]!.endDate).toBe('2027-04-30');
    expect(periods[11]).toEqual({ month: 12, startDate: '2027-12-01', endDate: '2027-12-31' });
  });

  it('U-012-02 handles leap years', () => {
    expect(monthlyPeriods(2028)[1]!.endDate).toBe('2028-02-29');
  });

  it('U-012-03 finds the period of a date', () => {
    const periods = monthlyPeriods(2027);
    expect(findPeriod(periods, '2027-03-31')?.month).toBe(3);
    expect(findPeriod(periods, '2027-04-01')?.month).toBe(4);
    expect(findPeriod(periods, '2026-12-31')).toBeUndefined();
  });

  it('rejects years outside a sensible range', () => {
    expect(() => monthlyPeriods(1899)).toThrow();
    expect(() => monthlyPeriods(2027.5)).toThrow();
  });
});
