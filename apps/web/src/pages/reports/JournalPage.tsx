import { useQuery } from '@tanstack/react-query';
import { Loading } from '../../components/Loading';
import { Link, useSearchParams } from 'react-router';
import { fr } from '../../i18n/fr';
import { formatDate, formatNonZero } from '../../lib/format';
import { fetchJournals, journalsQueryKey } from '../entries/queries';
import { EmptyReport, NoFiscalYear, RangeBar, ReportHeader } from './RangeBar';
import { exportUrl, fetchJournalListing } from './queries';
import { useReportRange } from './range';

export function JournalPage() {
  const t = fr.reports;
  const tj = t.journal;
  const [params, setParams] = useSearchParams();
  const { range, setRange, years, ready } = useReportRange();
  const hasYears = (years.data?.length ?? 0) > 0;
  const journals = useQuery({ queryKey: journalsQueryKey, queryFn: fetchJournals });
  const journalId = params.get('journal') ?? journals.data?.[0]?.id ?? null;
  const jl = useQuery({
    queryKey: ['reports', 'journal', journalId, range],
    queryFn: () => fetchJournalListing(journalId!, range),
    enabled: ready && hasYears && Boolean(journalId),
    placeholderData: (prev) => (prev?.journal.id === journalId ? prev : undefined),
  });

  const choose = (id: string) =>
    setParams(
      (p) => {
        p.set('journal', id);
        p.set('du', range.from);
        p.set('au', range.to);
        return p;
      },
      { replace: true },
    );

  return (
    <div className="page page-wide">
      <ReportHeader
        title={tj.title}
        sub={tj.sub}
        csvHref={
          ready && hasYears && journalId
            ? exportUrl('journal', { journalId, from: range.from, to: range.to }, 'csv')
            : undefined
        }
      />

      {!ready ? (
        <Loading query={years} />
      ) : !hasYears ? (
        <NoFiscalYear />
      ) : (
        <>
          <RangeBar range={range} onChange={setRange} years={years.data ?? []}>
            <div className="field report-journal">
              <span className="field-label">{tj.choose}</span>
              <div className="chips" role="group" aria-label={tj.choose}>
                {journals.data?.map((j) => (
                  <button
                    key={j.id}
                    type="button"
                    aria-pressed={journalId === j.id}
                    title={j.label}
                    onClick={() => choose(j.id)}
                  >
                    {j.code}
                  </button>
                ))}
              </div>
            </div>
          </RangeBar>

          {!jl.data ? (
            <Loading query={jl} />
          ) : jl.data.entries.length === 0 ? (
            <EmptyReport />
          ) : (
            <section className="card table-card report-card" aria-label={tj.title}>
              <div className="report-caption">
                <span>
                  <strong>{jl.data.journal.code}</strong> {jl.data.journal.label}
                  <span className="meta"> · {tj.entries(jl.data.entries.length)}</span>
                </span>
                <span>{t.rangeLabel(formatDate(range.from), formatDate(range.to))}</span>
              </div>
              <div className="report-scroll">
                <table className="data-table report-table journal-table">
                  <thead>
                    <tr>
                      <th scope="col">{t.colAccount}</th>
                      <th scope="col">{t.colAccountLabel}</th>
                      <th scope="col">{t.ledger.colLabel}</th>
                      <th scope="col" className="amount">
                        {t.debit}
                      </th>
                      <th scope="col" className="amount">
                        {t.credit}
                      </th>
                    </tr>
                  </thead>
                  {jl.data.entries.map((e) => (
                    <tbody key={e.id}>
                      <tr className="entry-row">
                        <th scope="rowgroup" colSpan={5}>
                          <Link to={`/ecritures/${e.id}`} className="num">
                            {e.number}
                          </Link>
                          <span className="num entry-date">{formatDate(e.date)}</span>
                          <span className="entry-title">{e.label}</span>
                        </th>
                      </tr>
                      {e.lines.map((l, i) => (
                        <tr key={i}>
                          <td className="num account-code">{l.accountCode}</td>
                          <td className="account-label">{l.accountLabel}</td>
                          <td className="entry-label-cell">{l.label}</td>
                          <td className="amount num">{formatNonZero(l.debit)}</td>
                          <td className="amount num">{formatNonZero(l.credit)}</td>
                        </tr>
                      ))}
                    </tbody>
                  ))}
                  <tfoot>
                    <tr>
                      <th scope="row" colSpan={3}>
                        {t.total}
                      </th>
                      <td className="amount num total-cell final">
                        {formatNonZero(jl.data.totalDebit)}
                      </td>
                      <td className="amount num total-cell final">
                        {formatNonZero(jl.data.totalCredit)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
