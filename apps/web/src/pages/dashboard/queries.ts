import type { Dashboard } from '@compta/domain';
import { api } from '../../api/client';
import { monthName } from '../../lib/deadline';

export const dashboardQueryKey = ['dashboard'] as const;
export const fetchDashboard = () => api<Dashboard>('/dashboard');

/** "2026-11" → "novembre"; "2026-T4" → "T4 2026"; "2026" → "2026". */
export function periodName(period: string, withYear = false): string {
  const month = /^(\d{4})-(\d{2})$/.exec(period);
  if (month) return `${monthName(Number(month[2]) - 1)}${withYear ? ` ${month[1]}` : ''}`;
  const quarter = /^(\d{4})-(T\d)$/.exec(period);
  if (quarter) return `${quarter[2]} ${quarter[1]}`;
  return period;
}

/** "2026-12-28" → "28/12". */
export const dayMonth = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
