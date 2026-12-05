import { describe, expect, it } from 'vitest';
import {
  DEADLINE_RULES,
  DEFAULT_DEADLINE_PROFILE,
  monthlyDeadline,
  upcomingDeadlines,
} from './deadlines.js';

const brief = (today: string, count: number, profile = DEFAULT_DEADLINE_PROFILE) =>
  upcomingDeadlines(today, profile, count).map((d) => [d.code, d.dueDate, d.period]);

describe('deadlines', () => {
  it('U-301 before the 28th: the previous month is due this month', () => {
    expect(monthlyDeadline('2026-12-05')).toEqual({
      declaredMonth: '2026-11',
      dueDate: '2026-12-28',
      daysLeft: 23,
    });
  });

  it('U-302 on the 28th it is due today; after it, the current month is next', () => {
    expect(monthlyDeadline('2026-12-28')).toMatchObject({ declaredMonth: '2026-11', daysLeft: 0 });
    expect(monthlyDeadline('2026-12-29')).toEqual({
      declaredMonth: '2026-12',
      dueDate: '2027-01-28',
      daysLeft: 30,
    });
  });

  it('U-303 across the year boundary', () => {
    expect(monthlyDeadline('2026-12-30')).toMatchObject({
      declaredMonth: '2026-12',
      dueDate: '2027-01-28',
    });
  });

  it('U-304 the next deadlines, sorted, for a company without employees', () => {
    expect(brief('2027-03-01', 5)).toEqual([
      ['IS_RETURN', '2027-03-25', '2026'],
      ['MONTHLY_RETURN', '2027-03-28', '2027-02'],
      ['MONTHLY_RETURN', '2027-04-28', '2027-03'],
      ['MONTHLY_RETURN', '2027-05-28', '2027-04'],
      ['MONTHLY_RETURN', '2027-06-28', '2027-05'],
    ]);
    expect(upcomingDeadlines('2027-03-01', DEFAULT_DEADLINE_PROFILE, 1)[0]).toMatchObject({
      daysLeft: 24,
      label: 'Déclaration annuelle de l’impôt sur les sociétés',
    });
  });

  it('U-305 the financial statements are due at the RNE by 31 July', () => {
    expect(brief('2027-07-01', 2)).toEqual([
      ['MONTHLY_RETURN', '2027-07-28', '2027-06'],
      ['RNE_FINANCIAL_STATEMENTS', '2027-07-31', '2026'],
    ]);
  });

  it('U-306 employees bring the quarterly CNSS returns; audited companies file the IS in June', () => {
    const withStaff = { ...DEFAULT_DEADLINE_PROFILE, hasEmployees: true };
    expect(brief('2027-01-01', 2, withStaff)).toEqual([
      ['CNSS', '2027-01-15', '2026-T4'],
      ['MONTHLY_RETURN', '2027-01-28', '2026-12'],
    ]);
    const audited = { ...DEFAULT_DEADLINE_PROFILE, audited: true };
    const codes = upcomingDeadlines('2027-03-01', audited, 6).map((d) => [d.code, d.dueDate]);
    expect(codes).not.toContainEqual(['IS_RETURN', '2027-03-25']);
    expect(codes).toContainEqual(['IS_RETURN', '2027-06-25']);
  });

  it('U-307 every rule names its source', () => {
    for (const rule of DEADLINE_RULES) {
      expect(rule.label.length).toBeGreaterThan(5);
      expect(rule.source).toMatch(/^https:\/\//);
    }
  });
});
