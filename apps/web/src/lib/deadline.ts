import { MONTHLY_DUE_DAY, monthlyDeadline as domainDeadline } from '@compta/domain';

export { MONTHLY_DUE_DAY };

export interface MonthlyDeadline {
  /** The month being declared (month is 0-based, like Date). */
  declaredMonth: { year: number; month: number };
  dueDate: Date;
  /** Whole days from today to the due date (0 = due today). */
  daysLeft: number;
}

/** "2026-12-05" for a local Date. */
export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The next monthly return to file, seen from `today` (rules in the domain). */
export function monthlyDeadline(today: Date): MonthlyDeadline {
  const d = domainDeadline(isoDay(today));
  const [y, m] = d.declaredMonth.split('-').map(Number);
  const [dy, dm, dd] = d.dueDate.split('-').map(Number);
  return {
    declaredMonth: { year: y!, month: m! - 1 },
    dueDate: new Date(dy!, dm! - 1, dd!),
    daysLeft: d.daysLeft,
  };
}

const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

export const monthName = (month: number) => MONTHS[month]!;
