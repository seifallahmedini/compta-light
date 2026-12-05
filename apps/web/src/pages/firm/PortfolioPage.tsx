import { formatMf, type PortfolioRow, type PortfolioStatus } from '@compta/domain';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useMe } from '../../auth/useMe';
import { Icon } from '../../components/Icon';
import { Loading } from '../../components/Loading';
import { fr } from '../../i18n/fr';
import { formatAmount } from '../../lib/format';
import { periodName } from '../dashboard/queries';
import { NewClientDialog } from './NewClientDialog';
import { fetchPortfolio, portfolioQueryKey, useOpenClient } from './queries';

const t = fr.firm;
/** Most pressing first. */
const ORDER: PortfolioStatus[] = ['blocked', 'ready', 'todo', 'no_year', 'declared'];
const capital = (s: string) => `${s[0]!.toUpperCase()}${s.slice(1)}`;
const mfShown = (mf: string) => (/^\d{7}[A-Z]{3}\d{3}$/.test(mf) ? formatMf(mf) : mf);

/** One line under the status: why it is blocked, or when it is due. */
function detail(r: PortfolioRow): string {
  const month = periodName(r.month);
  switch (r.status) {
    case 'blocked':
      return [
        r.draftCount ? t.detail.drafts(r.draftCount, month) : null,
        r.earlierOpenMonths.length
          ? t.detail.earlier(r.earlierOpenMonths.map((m) => periodName(m, true)).join(', '))
          : null,
        r.warnings ? t.detail.warnings(r.warnings) : null,
      ]
        .filter(Boolean)
        .join(' ; ');
    case 'declared':
      return t.detail.declared(capital(month));
    case 'no_year':
      return t.detail.noYear(month);
    default:
      return t.detail.dueIn(capital(month), r.daysLeft);
  }
}

const count = (n: number) =>
  n ? <span className="num">{n}</span> : <span className="muted">{t.none}</span>;

export function PortfolioPage() {
  const me = useMe().data;
  const portfolio = useQuery({ queryKey: portfolioQueryKey, queryFn: fetchPortfolio });
  const open = useOpenClient();
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/[\s/]/g, '');
    return [...(portfolio.data ?? [])]
      .filter(
        (r) =>
          !needle ||
          r.name.toLowerCase().includes(q.trim().toLowerCase()) ||
          r.matriculeFiscal.toLowerCase().includes(needle),
      )
      .sort(
        (a, b) =>
          ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.name.localeCompare(b.name, 'fr'),
      );
  }, [portfolio.data, q]);

  const summary = useMemo(() => {
    const all = portfolio.data ?? [];
    return ORDER.map((s) => [s, all.filter((r) => r.status === s).length] as const)
      .filter(([, n]) => n > 0)
      .map(([s, n]) => t.statusCount[s](n));
  }, [portfolio.data]);

  const newButton = (
    <button type="button" className="button-primary" onClick={() => setCreating(true)}>
      <Icon name="plus" size={18} />
      {t.newClient}
    </button>
  );
  const total = portfolio.data?.length ?? 0;

  return (
    <div className="page portfolio">
      <header className="page-head page-head-actions">
        <div>
          <h1 className="page-title">{t.portfolio}</h1>
          {me?.firm && <p className="page-sub">{me.firm.name}</p>}
        </div>
        {newButton}
      </header>

      {portfolio.isPending || portfolio.isError ? (
        <Loading query={portfolio} />
      ) : total === 0 ? (
        <section className="card empty-state">
          <span className="empty-icon" aria-hidden="true">
            <Icon name="building" size={22} />
          </span>
          <h2>{t.emptyTitle}</h2>
          <p>{me?.firm?.role === 'collaborator' ? t.emptyCollaborator : t.emptyText}</p>
          {newButton}
        </section>
      ) : (
        <>
          <div className="toolbar">
            <label className="search">
              <Icon name="search" size={18} />
              <span className="visually-hidden">{t.search}</span>
              <input
                type="search"
                aria-label={t.search}
                placeholder={t.search}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
            <p className="table-meta portfolio-summary" aria-live="polite">
              {t.count(total)} : {t.summary(summary)}
            </p>
          </div>
          <div className="card table-card">
            <table className="data-table portfolio-table">
              <caption className="visually-hidden">{t.tableCaption}</caption>
              <thead>
                <tr>
                  <th scope="col">{t.colClient}</th>
                  <th scope="col">{t.colStatus}</th>
                  <th scope="col" className="num">
                    {t.colDrafts}
                  </th>
                  <th scope="col" className="num">
                    {t.colTeif}
                  </th>
                  <th scope="col" className="num">
                    {t.colBank}
                  </th>
                  <th scope="col" className="num">
                    {t.colToPay}
                  </th>
                  <th scope="col">{t.colTeam}</th>
                  <th scope="col">
                    <span className="visually-hidden">{t.open}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.tenantId} data-status={r.status}>
                    <td>
                      <span className="row-title">{r.name}</span>
                      <span className="row-sub num">{mfShown(r.matriculeFiscal)}</span>
                    </td>
                    <td>
                      <span className="status-chip" data-status={r.status}>
                        {t.status[r.status]}
                      </span>
                      <span className="row-sub">{detail(r)}</span>
                    </td>
                    <td className="num">{count(r.drafts)}</td>
                    <td className="num">{count(r.teifPending)}</td>
                    <td className="num">{count(r.bankUnmatched)}</td>
                    <td className="num">
                      {r.tvaCredit && r.tvaCredit !== '0.000' && r.toPay === '0.000' ? (
                        <span className="muted">{t.credit(formatAmount(r.tvaCredit))}</span>
                      ) : r.toPay ? (
                        formatAmount(r.toPay)
                      ) : (
                        <span className="muted">{t.none}</span>
                      )}
                    </td>
                    <td className="portfolio-team">
                      {r.assignees.length ? (
                        r.assignees.map((a) => a.name).join(', ')
                      ) : (
                        <span className="muted">{t.adminsOnly}</span>
                      )}
                    </td>
                    <td className="row-actions">
                      <button
                        type="button"
                        className="button-secondary button-small"
                        aria-label={t.openLabel(r.name)}
                        disabled={open.isPending}
                        onClick={() => open.mutate({ tenantId: r.tenantId })}
                      >
                        {t.open}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <p className="table-empty">{t.noMatch}</p>}
          </div>
        </>
      )}
      {creating && <NewClientDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
