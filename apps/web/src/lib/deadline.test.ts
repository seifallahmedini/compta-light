import { describe, expect, it } from 'vitest';
import { monthlyDeadline } from './deadline';

describe('monthly TVA deadline', () => {
  it('is the 28th of the month after the declared month', () => {
    const d = monthlyDeadline(new Date(2026, 11, 4)); // 4 Dec 2026
    expect(d.declaredMonth).toEqual({ year: 2026, month: 10 }); // November
    expect(d.dueDate).toEqual(new Date(2026, 11, 28));
    expect(d.daysLeft).toBe(24);
  });

  it('on the 28th, the deadline is today', () => {
    const d = monthlyDeadline(new Date(2026, 11, 28, 15, 0));
    expect(d.daysLeft).toBe(0);
    expect(d.declaredMonth.month).toBe(10);
  });

  it('after the 28th, it moves to the current month (due next month)', () => {
    const d = monthlyDeadline(new Date(2026, 11, 29));
    expect(d.declaredMonth).toEqual({ year: 2026, month: 11 });
    expect(d.dueDate).toEqual(new Date(2027, 0, 28));
    expect(d.daysLeft).toBe(30);
  });

  it('handles January (declares December of the previous year)', () => {
    const d = monthlyDeadline(new Date(2027, 0, 10));
    expect(d.declaredMonth).toEqual({ year: 2026, month: 11 });
  });
});
