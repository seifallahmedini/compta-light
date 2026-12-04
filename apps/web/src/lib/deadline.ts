/** Day of the month by which the monthly TVA / RS return is due (for companies). */
export const MONTHLY_DUE_DAY = 28;

export interface MonthlyDeadline {
  /** The month being declared (month is 0-based, like Date). */
  declaredMonth: { year: number; month: number };
  dueDate: Date;
  /** Whole days from today to the due date (0 = due today). */
  daysLeft: number;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** The next monthly return to file, seen from `today`. */
export function monthlyDeadline(today: Date): MonthlyDeadline {
  const day = startOfDay(today);
  let dueDate = new Date(day.getFullYear(), day.getMonth(), MONTHLY_DUE_DAY);
  if (day > dueDate) dueDate = new Date(day.getFullYear(), day.getMonth() + 1, MONTHLY_DUE_DAY);
  const declared = new Date(dueDate.getFullYear(), dueDate.getMonth() - 1, 1);
  const daysLeft = Math.round((dueDate.getTime() - day.getTime()) / 86_400_000);
  return {
    declaredMonth: { year: declared.getFullYear(), month: declared.getMonth() },
    dueDate,
    daysLeft,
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
