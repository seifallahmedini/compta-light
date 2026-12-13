import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ApiError } from '../../api/client';
import { Icon } from '../../components/Icon';
import { Loading } from '../../components/Loading';
import { fr } from '../../i18n/fr';
import { longDate } from './explainForecast';
import { monthTitle } from './monthLabels';
import { fetchMonths, monthsQueryKey } from './queries';

const t = fr.owner.month.list;

/** One row per month, the current one first: where each stands and when it is due. */
export function MonthsPage() {
  const months = useQuery({ queryKey: monthsQueryKey, queryFn: fetchMonths });
  const noYear = months.error instanceof ApiError && months.error.problem.code === 'NO_FISCAL_YEAR';
  const rows = months.data?.months ?? [];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">{t.title}</h1>
          <p className="page-sub">{t.sub}</p>
        </div>
      </header>

      {noYear || (months.data && rows.length === 0) ? (
        <section className="card empty-state">
          <p>{t.empty}</p>
          <Link to="/exercices?ouvrir=1" className="button-primary">
            {t.openYear}
          </Link>
        </section>
      ) : !months.data ? (
        <Loading query={months} />
      ) : (
        <ul className="month-list card">
          {rows.map((m) => {
            const title = monthTitle(m.month);
            return (
              <li key={m.month}>
                <Link
                  to={`/gerant/mois/${m.month}`}
                  className="month-row"
                  aria-label={t.open(title)}
                  data-state={m.closed ? 'closed' : m.ready ? 'ready' : 'open'}
                >
                  <span className="month-row-title">{title}</span>
                  <span className="month-row-state">
                    <Icon name={m.closed ? 'lock' : m.ready ? 'check' : 'alert'} size={16} />
                    {m.closed ? t.closed : m.ready ? t.complete : t.gaps(m.gapCount)}
                  </span>
                  <span className="month-row-due">
                    {m.closed ? '' : t.due(longDate(m.deadline.dueDate))}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
