import { describe, expect, it } from 'vitest';
import { upcomingDeadlines, DEFAULT_DEADLINE_PROFILE } from './deadlines.js';
import { Money } from './money.js';
import { forecastYearEnd, yearEndRule, type YearEndInput } from './yearEndTax.js';

const m = (s: string) => Money.fromString(s);

const base = (over: Partial<YearEndInput> = {}): YearEndInput => ({
  yearStart: '2026-01-01',
  yearEnd: '2026-12-31',
  today: '2026-12-31',
  turnoverHt: m('0'),
  turnoverTtc: m('0'),
  revenue: m('0'),
  expenses: m('0'),
  rsSuffered: m('0'),
  instalmentsPaid: m('0'),
  previousIs: null,
  tvaToPay: m('0'),
  project: false,
  ...over,
});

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

describe('forecastYearEnd', () => {
  it('U-604 a profit pays IS when it is above the minimum tax', () => {
    const f = forecastYearEnd(
      base({ revenue: m('300000'), expenses: m('200000'), turnoverTtc: m('500000') }),
    );
    expect(f.result.toString()).toBe('100000.000');
    expect(f.is.toString()).toBe('20000.000');
    expect(f.minimumTax.toString()).toBe('1000.000');
    expect(f.taxDue.toString()).toBe('20000.000');
    expect(f.applied).toBe('IS');
  });

  it('U-605 a loss pays the minimum tax', () => {
    const f = forecastYearEnd(
      base({ revenue: m('100000'), expenses: m('105000'), turnoverTtc: m('300000') }),
    );
    expect(f.is.toString()).toBe('0.000');
    expect(f.minimumTax.toString()).toBe('600.000');
    expect(f.taxDue.toString()).toBe('600.000');
    expect(f.applied).toBe('MINIMUM');
  });

  it('U-606 the minimum tax has a floor', () => {
    const f = forecastYearEnd(
      base({ revenue: m('10000'), expenses: m('11000'), turnoverTtc: m('100000') }),
    );
    expect(f.minimumTax.toString()).toBe('500.000');
  });

  it('U-607 CSS is 3 % of the profit with a floor', () => {
    expect(forecastYearEnd(base({ revenue: m('1000') })).css.toString()).toBe('400.000');
    expect(forecastYearEnd(base({ revenue: m('100000') })).css.toString()).toBe('3000.000');
  });

  it('U-608 withholding suffered and instalments reduce the balance', () => {
    const f = forecastYearEnd(
      base({
        revenue: m('100000'),
        turnoverTtc: m('119000'),
        rsSuffered: m('6000'),
        instalmentsPaid: m('9000'),
      }),
    );
    // IS 20 000 + CSS 3 000 − 6 000 − 9 000
    expect(f.balance.toString()).toBe('8000.000');
    expect(f.balanceDueDate).toBe('2027-03-25');
  });

  it('U-609 more credits than tax gives a surplus, nothing to set aside for it', () => {
    const f = forecastYearEnd(
      base({ revenue: m('10000'), turnoverTtc: m('11900'), rsSuffered: m('9000') }),
    );
    expect(f.balance.isNegative()).toBe(true);
    expect(f.toSetAside.balance.toString()).toBe('0.000');
  });

  it('U-610 projects the year in proportion to the days elapsed', () => {
    const f = forecastYearEnd(
      base({
        today: '2026-07-02', // day 183 of 365
        revenue: m('40000'),
        turnoverTtc: m('47600'),
        project: true,
      }),
    );
    expect(f.projected).toBe(true);
    expect(f.elapsedDays).toBe(183);
    // 40 000 × 365 / 183
    expect(f.result.toString()).toBe('79781.421');
    expect(f.projectionNote).toBeNull();
  });

  it('U-611 does not project in the first 30 days', () => {
    const f = forecastYearEnd(base({ today: '2026-01-10', revenue: m('5000'), project: true }));
    expect(f.projected).toBe(false);
    expect(f.projectionNote).toBe('TOO_EARLY');
    expect(f.result.toString()).toBe('5000.000');
  });

  it('U-612 instalments follow last year’s IS and feed the amount to set aside', () => {
    const f = forecastYearEnd(
      base({
        today: '2026-10-01',
        revenue: m('100000'),
        turnoverTtc: m('119000'),
        previousIs: m('10000'),
        instalmentsPaid: m('3000'),
        tvaToPay: m('1500'),
      }),
    );
    expect(f.instalments.map((i) => [i.dueDate, i.amount.toString(), i.status])).toEqual([
      ['2026-06-28', '3000.000', 'paid'],
      ['2026-09-28', '3000.000', 'overdue'],
      ['2026-12-28', '3000.000', 'due'],
    ]);
    // Balance: IS 20 000 + CSS 3 000 − all instalments 9 000 = 14 000
    expect(f.balance.toString()).toBe('14000.000');
    expect(f.toSetAside.instalments.toString()).toBe('6000.000');
    expect(f.toSetAside.balance.toString()).toBe('14000.000');
    expect(f.toSetAside.tva.toString()).toBe('1500.000');
    expect(f.toSetAside.total.toString()).toBe('21500.000');

    const first = forecastYearEnd(base({ revenue: m('100000') }));
    expect(first.instalments).toEqual([]);
  });
});
