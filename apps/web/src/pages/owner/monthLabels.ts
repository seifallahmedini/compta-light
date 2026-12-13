import { monthName } from '../../lib/deadline';

/** "Novembre 2026". */
export function monthTitle(month: string): string {
  const name = monthName(Number(month.slice(5, 7)) - 1);
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${month.slice(0, 4)}`;
}
