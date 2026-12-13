import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DEADLINE_PROFILE,
  monthlyDueDate,
  upcomingDeadlines,
  type DeadlineProfile,
} from './deadlines.js';

const profile = (over: Partial<DeadlineProfile> = {}): DeadlineProfile => ({
  ...DEFAULT_DEADLINE_PROFILE,
  carryWeekends: true,
  ...over,
});

describe('monthly return due date by profile', () => {
  it('U-820 is the 20th in remote declaration and the 28th otherwise', () => {
    expect(monthlyDueDate('2026-11', profile({ remoteDeclaration: true }))).toMatchObject({
      dueDate: '2026-12-21',
      assumed: false,
    });
    expect(monthlyDueDate('2026-11', profile({ remoteDeclaration: false }))).toMatchObject({
      dueDate: '2026-12-28',
      assumed: false,
    });
  });

  it('U-821 an unknown profile uses the 28th and says it is assumed', () => {
    expect(monthlyDueDate('2026-11', profile({ remoteDeclaration: null }))).toEqual({
      dueDate: '2026-12-28',
      assumed: true,
    });
  });

  it('U-822 a Saturday moves to Monday', () => {
    // 28 March 2026 is a Saturday: the DGI set 30 March.
    expect(monthlyDueDate('2026-02', profile({ remoteDeclaration: false })).dueDate).toBe(
      '2026-03-30',
    );
  });

  it('U-823 a Sunday moves to Monday', () => {
    // 20 September 2026 is a Sunday: the DGI set 21 September for remote filers.
    expect(monthlyDueDate('2026-08', profile({ remoteDeclaration: true })).dueDate).toBe(
      '2026-09-21',
    );
  });

  it('U-824 a Saturday at the start of a month', () => {
    // 28 February 2026 is a Saturday: the DGI set 2 March.
    expect(monthlyDueDate('2026-01', profile({ remoteDeclaration: false })).dueDate).toBe(
      '2026-03-02',
    );
  });

  it('without the carry option dates are not moved (the dashboard keeps its behaviour)', () => {
    expect(
      monthlyDueDate('2026-02', { ...DEFAULT_DEADLINE_PROFILE, remoteDeclaration: false }).dueDate,
    ).toBe('2026-03-28');
  });

  it('U-825 the other deadlines do not change with the monthly profile', () => {
    const base = upcomingDeadlines('2026-12-01', DEFAULT_DEADLINE_PROFILE, 8).filter(
      (d) => d.code !== 'MONTHLY_RETURN',
    );
    const remote = upcomingDeadlines('2026-12-01', profile({ remoteDeclaration: true }), 8).filter(
      (d) => d.code !== 'MONTHLY_RETURN',
    );
    expect(remote.map((d) => [d.code, d.dueDate])).toEqual(base.map((d) => [d.code, d.dueDate]));
  });

  it('the monthly rule of the list follows the profile and flags the assumption', () => {
    const next = upcomingDeadlines('2026-12-01', profile({ remoteDeclaration: true }), 3).find(
      (d) => d.code === 'MONTHLY_RETURN',
    )!;
    expect(next).toMatchObject({ dueDate: '2026-12-21', period: '2026-11', assumed: false });
    const unknown = upcomingDeadlines('2026-12-01', profile(), 3).find(
      (d) => d.code === 'MONTHLY_RETURN',
    )!;
    expect(unknown).toMatchObject({ dueDate: '2026-12-28', assumed: true });
  });
});
