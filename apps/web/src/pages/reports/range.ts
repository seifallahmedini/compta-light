import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { isValidIsoDate, type FiscalYear } from '@compta/domain';
import { fr } from '../../i18n/fr';
import { todayIso } from '../../lib/format';
import { fetchFiscalYears, fiscalYearsQueryKey } from '../fiscal/queries';

export interface Range {
  from: string;
  to: string;
}

export interface Preset extends Range {
  key: string;
  label: string;
  group: string;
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

/** The whole fiscal year, then each of its months, newest year first. */
export function presets(years: FiscalYear[]): Preset[] {
  return [...years]
    .sort((a, b) => b.year - a.year)
    .flatMap((y) => {
      const group = fr.reports.fiscalYear(y.year);
      return [
        {
          key: `${y.startDate}_${y.endDate}`,
          from: y.startDate,
          to: y.endDate,
          label: group,
          group,
        },
        ...y.periods.map((p) => {
          const [yy, mm] = p.startDate.split('-');
          const label = `${MONTHS[Number(mm) - 1]} ${yy}`;
          return {
            key: `${p.startDate}_${p.endDate}`,
            from: p.startDate,
            to: p.endDate,
            label: label[0]!.toUpperCase() + label.slice(1),
            group,
          };
        }),
      ];
    });
}

/** Default range: the fiscal year containing today, else the latest one, else the calendar year. */
export function defaultRange(years: FiscalYear[], today = todayIso()): Range {
  const current = years.find((y) => y.startDate <= today && today <= y.endDate);
  const latest = [...years].sort((a, b) => b.year - a.year)[0];
  const year = current ?? latest;
  if (year) return { from: year.startDate, to: year.endDate };
  const y = today.slice(0, 4);
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}

/** The report period lives in the URL (?du=…&au=…) so a report can be bookmarked or shared. */
export function useReportRange() {
  const [params, setParams] = useSearchParams();
  const years = useQuery({ queryKey: fiscalYearsQueryKey, queryFn: fetchFiscalYears });
  const fallback = defaultRange(years.data ?? []);
  const du = params.get('du');
  const au = params.get('au');
  const range: Range = {
    from: du && isValidIsoDate(du) ? du : fallback.from,
    to: au && isValidIsoDate(au) ? au : fallback.to,
  };
  const setRange = (next: Range) =>
    setParams(
      (p) => {
        p.set('du', next.from);
        p.set('au', next.to);
        return p;
      },
      { replace: true },
    );
  return { range, setRange, years, ready: years.isSuccess };
}

/** URL of a report with the same period, for links between reports. */
export const withRange = (path: string, range: Range, extra: Record<string, string> = {}) =>
  `${path}?${new URLSearchParams({ ...extra, du: range.from, au: range.to })}`;
