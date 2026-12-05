import { useQuery } from '@tanstack/react-query';
import { Loading } from '../../components/Loading';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Icon } from '../../components/Icon';
import { fr } from '../../i18n/fr';
import { formatAmount, formatDate } from '../../lib/format';
import { fetchFiscalYears, fiscalYearsQueryKey } from '../fiscal/queries';
import { presets } from '../reports/range';
import { entriesQueryKey, fetchEntries, fetchJournals, journalsQueryKey } from './queries';

/** Same as the API's list limit (apps/api/src/modules/entries/repo.ts). */
const ENTRIES_LIMIT = 300;

type Status = 'all' | 'draft' | 'posted';

export function EntriesList() {
  const t = fr.entries;
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [journalId, setJournalId] = useState<string | null>(null);
  const [search] = useSearchParams();
  // `?statut=brouillon` (e.g. from the monthly declaration) opens the list on drafts.
  const [status, setStatus] = useState<Status>(() =>
    search.get('statut') === 'brouillon' ? 'draft' : 'all',
  );
  const journals = useQuery({ queryKey: journalsQueryKey, queryFn: fetchJournals });
  const years = useQuery({ queryKey: fiscalYearsQueryKey, queryFn: fetchFiscalYears });
  const periods = presets(years.data ?? []);
  const [periodKey, setPeriodKey] = useState('');
  const period = periods.find((p) => `${p.from}|${p.to}` === periodKey);
  const params = {
    q: q.trim() || undefined,
    journalId: journalId ?? undefined,
    status: status === 'all' ? undefined : status,
    from: period?.from,
    to: period?.to,
  };
  const entries = useQuery({
    queryKey: [...entriesQueryKey, params],
    queryFn: () => fetchEntries(params),
    placeholderData: (prev) => prev,
  });
  const list = entries.data ?? [];
  const filtered = Boolean(params.q || params.journalId || params.status || period);
  // The API returns the latest ENTRIES_LIMIT entries: say so rather than hide older ones.
  const truncated = list.length >= ENTRIES_LIMIT;

  const newButton = (
    <div className="head-actions">
      <Link to="/ecritures/import" className="button-secondary button-icon">
        <Icon name="download" size={16} />
        {t.importInvoices}
      </Link>
      <Link to="/ecritures/nouvelle" className="button-secondary button-icon">
        <Icon name="plus" size={16} />
        {t.new}
      </Link>
      <Link to="/ecritures/facture" className="button-primary">
        <Icon name="plus" size={18} />
        {t.quick}
      </Link>
    </div>
  );

  return (
    <div className="page">
      <header className="page-head page-head-actions">
        <div>
          <h1 className="page-title">{t.title}</h1>
          <p className="page-sub">{t.sub}</p>
        </div>
        {newButton}
      </header>

      <div className="toolbar">
        <label className="search">
          <Icon name="search" size={18} />
          <span className="visually-hidden">{t.search}</span>
          <input
            type="search"
            placeholder={t.search}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <label className="period-select">
          <span className="visually-hidden">{t.periodFilter}</span>
          <select
            className="select"
            value={periodKey}
            onChange={(e) => setPeriodKey(e.target.value)}
            aria-label={t.periodFilter}
          >
            <option value="">{t.allDates}</option>
            {[...new Set(periods.map((p) => p.group))].map((g) => (
              <optgroup key={g} label={g}>
                {periods
                  .filter((p) => p.group === g)
                  .map((p) => (
                    <option key={`${p.from}|${p.to}`} value={`${p.from}|${p.to}`}>
                      {p.label}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <div className="chips" role="group" aria-label={t.journalFilter}>
          <button
            type="button"
            aria-pressed={journalId === null}
            onClick={() => setJournalId(null)}
          >
            {t.allJournals}
          </button>
          {journals.data?.map((j) => (
            <button
              key={j.id}
              type="button"
              aria-pressed={journalId === j.id}
              title={j.label}
              aria-label={`${t.journalFilter} ${j.code}, ${j.label}`}
              onClick={() => setJournalId(journalId === j.id ? null : j.id)}
            >
              {j.code}
            </button>
          ))}
        </div>
        <div className="chips" role="group" aria-label={t.statusFilter}>
          {(
            [
              ['all', t.statusAll],
              ['draft', t.statusDraft],
              ['posted', t.statusPosted],
            ] as const
          ).map(([value, text]) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              onClick={() => setStatus(value)}
            >
              {text}
            </button>
          ))}
        </div>
      </div>

      {entries.isPending || entries.isError ? (
        <Loading query={entries} />
      ) : list.length === 0 && !filtered ? (
        <section className="card empty-state">
          <span className="empty-icon" aria-hidden="true">
            <Icon name="book" size={22} />
          </span>
          <h2>{t.emptyTitle}</h2>
          <p>{t.emptyText}</p>
          {newButton}
        </section>
      ) : (
        <>
          <p className="table-meta" aria-live="polite">
            {t.count(list.length)}
          </p>
          <div className="card table-card">
            <table className="data-table entries-table">
              <thead>
                <tr>
                  <th scope="col">{t.colNumber}</th>
                  <th scope="col">{t.colDate}</th>
                  <th scope="col">{t.colJournal}</th>
                  <th scope="col">{t.colLabel}</th>
                  <th scope="col" className="amount">
                    {t.colAmount}
                  </th>
                  <th scope="col">{t.colStatus}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((e) => (
                  <tr
                    key={e.id}
                    className="row-link"
                    onClick={() => navigate(`/ecritures/${e.id}`)}
                  >
                    <td className="num">
                      <Link to={`/ecritures/${e.id}`} onClick={(ev) => ev.stopPropagation()}>
                        {e.number ?? t.draft}
                      </Link>
                    </td>
                    <td className="num">{formatDate(e.date)}</td>
                    <td>
                      <span className="tag tag-quiet" title={e.journal.label}>
                        {e.journal.code}
                      </span>
                    </td>
                    <td className="entry-label-cell">{e.label}</td>
                    <td className="amount num">{formatAmount(e.totalDebit)}</td>
                    <td>
                      <span className="tags">
                        {e.status === 'draft' ? (
                          <span className="tag">{t.draft}</span>
                        ) : (
                          <span className="tag tag-success">{t.posted}</span>
                        )}
                        {e.reversedById && <span className="tag tag-warn">{t.reversed}</span>}
                        {e.reversesEntryId && <span className="tag">{t.reversal}</span>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length === 0 && <p className="table-empty">{t.emptyFiltered}</p>}
            {truncated && (
              <p className="table-empty" role="status">
                {t.truncated(ENTRIES_LIMIT)}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
