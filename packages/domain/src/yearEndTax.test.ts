import { describe, expect, it } from 'vitest';
import { upcomingDeadlines, DEFAULT_DEADLINE_PROFILE } from './deadlines.js';
import { yearEndRule } from './yearEndTax.js';

describe('year-end rules', () => {
  it('U-601 finds the rule in force at a date, with its source', () => {
    const r = yearEndRule('IS_RATE', '2026-06-01');
    expect(r.kind).toBe('rate');
    expect(r.kind === 'rate' && r.rateBp).toBe(2000);
    expect(r.source).toMatch(/^https:\/\//);
    expect(r.validFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('U-602 refuses a date before every rule', () => {
    expect(() => yearEndRule('CSS_RATE', '1990-01-01')).toThrow(/CSS_RATE/);
  });

  it('U-603 lists instalments only when they are due', () => {
    const codes = (instalmentsDue: boolean) =>
      upcomingDeadlines('2026-07-01', { ...DEFAULT_DEADLINE_PROFILE, instalmentsDue }, 20)
        .filter((d) => d.code === 'IS_INSTALMENT')
        .map((d) => d.dueDate);
    expect(codes(true)[0]).toBe('2026-09-28');
    expect(codes(true)).toContain('2026-12-28');
    expect(codes(false)).toEqual([]);
  });
});
