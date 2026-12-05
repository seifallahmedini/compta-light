import { useQuery } from '@tanstack/react-query';
import { Loading } from '../../components/Loading';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useToast } from '../../components/toast/Toasts';
import { Icon } from '../../components/Icon';
import { fr } from '../../i18n/fr';
import { OpenYearDialog } from './OpenYearDialog';
import { fetchFiscalYears, fiscalYearsQueryKey, suggestedYear } from './queries';

export function FiscalYears() {
  const t = fr.fiscal;
  const years = useQuery({ queryKey: fiscalYearsQueryKey, queryFn: fetchFiscalYears });
  const [params, setParams] = useSearchParams();
  const [dialogOpen, setDialogOpen] = useState(false);
  const toast = useToast();
  // The command bar's "Ouvrir un exercice" arrives with ?ouvrir=1.
  useEffect(() => {
    if (params.get('ouvrir') === '1') {
      setDialogOpen(true);
      setParams({}, { replace: true });
    }
  }, [params, setParams]);
  const list = years.data ?? [];
  const next = suggestedYear(list);

  const openButton = (
    <button type="button" className="button-primary" onClick={() => setDialogOpen(true)}>
      <Icon name="plus" size={18} />
      {t.open(next)}
    </button>
  );

  return (
    <div className="page">
      <header className="page-head page-head-actions">
        <div>
          <h1 className="page-title">{t.title}</h1>
          <p className="page-sub">{t.sub}</p>
        </div>
        {list.length > 0 && openButton}
      </header>

      {years.isPending || years.isError ? (
        <Loading query={years} />
      ) : list.length === 0 ? (
        <section className="card empty-state">
          <span className="empty-icon" aria-hidden="true">
            <Icon name="calendar" size={22} />
          </span>
          <h2>{t.emptyTitle}</h2>
          <p>{t.emptyText}</p>
          {openButton}
        </section>
      ) : (
        <div className="years">
          {[...list].reverse().map((fy) => {
            const openCount = fy.periods.filter((p) => p.status === 'open').length;
            return (
              <section key={fy.id} className="card year" aria-labelledby={`fy-${fy.year}`}>
                <div className="card-head">
                  <div>
                    <h2 id={`fy-${fy.year}`}>{t.yearTitle(fy.year)}</h2>
                    <p className="card-sub">{t.yearRange(fy.year)}</p>
                  </div>
                  <span className="badge">{t.openCount(openCount)}</span>
                </div>
                <ol className="months">
                  {fy.periods.map((p) => (
                    <li key={p.id} className="month" data-status={p.status}>
                      <span className="month-name">{t.monthsShort[p.month - 1]}</span>
                      <span className="month-status">
                        <span className="dot" aria-hidden="true" />
                        {p.status === 'open' ? t.statusOpen : t.statusLocked}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            );
          })}
        </div>
      )}

      {dialogOpen && (
        <OpenYearDialog
          initialYear={next}
          onClose={() => setDialogOpen(false)}
          onOpened={(fy) => {
            setDialogOpen(false);
            toast(t.opened(fy.year));
          }}
        />
      )}
    </div>
  );
}
