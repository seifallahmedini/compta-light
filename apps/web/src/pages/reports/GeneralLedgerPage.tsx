import { useQuery } from '@tanstack/react-query';
import { Loading } from '../../components/Loading';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AccountPicker } from '../../components/AccountPicker';
import { fr } from '../../i18n/fr';
import { formatBalance, formatDate, formatNonZero } from '../../lib/format';
import { accountsQueryKey, fetchAccounts } from '../chart/queries';
import { EmptyReport, NoFiscalYear, RangeBar, ReportHeader } from './RangeBar';
import { exportUrl, fetchGeneralLedger } from './queries';
import { useReportRange } from './range';

export function GeneralLedgerPage() {
  const t = fr.reports;
  const tl = t.ledger;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const accountId = params.get('compte');
  const { range, setRange, years, ready } = useReportRange();
  const hasYears = (years.data?.length ?? 0) > 0;
  const accounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts });
  const gl = useQuery({
    queryKey: ['reports', 'general-ledger', accountId, range],
    queryFn: () => fetchGeneralLedger(accountId!, range),
    enabled: ready && hasYears && Boolean(accountId),
    placeholderData: (prev) => (prev?.account.id === accountId ? prev : undefined),
  });
  const summary = gl.data && !gl.data.account.isPostable;

  const chooseAccount = (id: string | null) =>
    setParams(
      (p) => {
        if (id) p.set('compte', id);
        else p.delete('compte');
        p.set('du', range.from);
        p.set('au', range.to);
        return p;
      },
      { replace: true },
    );

  return (
    <div className="page page-wide">
      <ReportHeader
        title={tl.title}
        sub={tl.sub}
        csvHref={
          ready && hasYears && accountId
            ? exportUrl('general-ledger', { accountId, from: range.from, to: range.to }, 'csv')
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
            <div className="field report-account">
              <span className="field-label" id="ledger-account-label">
                {tl.choose}
              </span>
              <div className="report-picker">
                <AccountPicker
                  accounts={accounts.data ?? []}
                  value={accountId}
                  onChange={chooseAccount}
                  label={tl.choose}
                  includeSummary
                  autoFocus={!accountId}
                  placeholder="411, banque, TVA…"
                />
              </div>
            </div>
          </RangeBar>

          {!accountId ? (
            <p className="report-prompt">{tl.choosePrompt}</p>
          ) : !gl.data ? (
            <Loading query={gl} />
          ) : gl.data.lines.length === 0 && gl.data.opening === '0.000' ? (
            <EmptyReport />
          ) : (
            <section className="card table-card report-card" aria-label={tl.title}>
              <div className="report-caption">
                <span>
                  <strong className="num">{gl.data.account.code}</strong> {gl.data.account.label}
                  {summary && <span className="meta"> · {tl.includesSub}</span>}
                </span>
                <span>{t.rangeLabel(formatDate(range.from), formatDate(range.to))}</span>
              </div>
              <div className="report-scroll">
                <table className="data-table report-table ledger-table">
                  <thead>
                    <tr>
                      <th scope="col">{tl.colDate}</th>
                      <th scope="col">{tl.colJournal}</th>
                      <th scope="col">{tl.colNumber}</th>
                      {summary && <th scope="col">{t.colAccount}</th>}
                      <th scope="col">{tl.colLabel}</th>
                      <th scope="col" className="amount">
                        {t.debit}
                      </th>
                      <th scope="col" className="amount">
                        {t.credit}
                      </th>
                      <th scope="col" className="amount">
                        {tl.colBalance}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="opening-row">
                      <td colSpan={summary ? 7 : 6}>{tl.openingRow(formatDate(range.from))}</td>
                      <td className="amount num">{formatBalance(gl.data.opening)}</td>
                    </tr>
                    {gl.data.lines.map((l, i) => (
                      <tr
                        key={`${l.entryId}-${i}`}
                        className="row-link"
                        onClick={() => navigate(`/ecritures/${l.entryId}`)}
                      >
                        <td className="num">{formatDate(l.date)}</td>
                        <td>
                          <span className="tag tag-quiet">{l.journalCode}</span>
                        </td>
                        <td className="num nowrap">
                          <Link
                            to={`/ecritures/${l.entryId}`}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={tl.openEntry(l.number)}
                          >
                            {l.number}
                          </Link>
                        </td>
                        {summary && <td className="num">{l.accountCode}</td>}
                        <td className="entry-label-cell">{l.label}</td>
                        <td className="amount num">{formatNonZero(l.debit)}</td>
                        <td className="amount num">{formatNonZero(l.credit)}</td>
                        <td className="amount num running">{formatBalance(l.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row" colSpan={summary ? 5 : 4}>
                        {tl.closingRow}
                      </th>
                      <td className="amount num total-cell">{formatNonZero(gl.data.totalDebit)}</td>
                      <td className="amount num total-cell">
                        {formatNonZero(gl.data.totalCredit)}
                      </td>
                      <td className="amount num total-cell final">
                        {formatBalance(gl.data.closing)}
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
