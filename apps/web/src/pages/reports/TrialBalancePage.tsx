import { useQuery } from '@tanstack/react-query';
import { Loading } from '../../components/Loading';
import { Fragment } from 'react';
import { Link, useNavigate } from 'react-router';
import type { TrialBalanceAmounts } from '@compta/domain';
import { Icon } from '../../components/Icon';
import { fr } from '../../i18n/fr';
import { formatDate, formatNonZero } from '../../lib/format';
import { EmptyReport, NoFiscalYear, RangeBar, ReportHeader } from './RangeBar';
import { exportUrl, fetchTrialBalance } from './queries';
import { useReportRange, withRange } from './range';

function Amounts({ a, strong }: { a: TrialBalanceAmounts; strong?: boolean }) {
  const cls = `amount num${strong ? ' total-cell' : ''}`;
  return (
    <>
      <td className={`${cls} col-group-start`}>{formatNonZero(a.openingDebit)}</td>
      <td className={cls}>{formatNonZero(a.openingCredit)}</td>
      <td className={`${cls} col-group-start`}>{formatNonZero(a.debit)}</td>
      <td className={cls}>{formatNonZero(a.credit)}</td>
      <td className={`${cls} col-group-start`}>{formatNonZero(a.closingDebit)}</td>
      <td className={cls}>{formatNonZero(a.closingCredit)}</td>
    </>
  );
}

export function TrialBalancePage() {
  const t = fr.reports;
  const navigate = useNavigate();
  const { range, setRange, years, ready } = useReportRange();
  const hasYears = (years.data?.length ?? 0) > 0;
  const tb = useQuery({
    queryKey: ['reports', 'trial-balance', range],
    queryFn: () => fetchTrialBalance(range),
    enabled: ready && hasYears,
    placeholderData: (prev) => prev,
  });
  const ledgerLink = (accountId: string) =>
    withRange('/etats/grand-livre', range, { compte: accountId });
  const balanced =
    tb.data &&
    tb.data.totals.closingDebit === tb.data.totals.closingCredit &&
    tb.data.totals.debit === tb.data.totals.credit;

  return (
    <div className="page page-wide">
      <ReportHeader
        title={t.trialBalance.title}
        sub={t.trialBalance.sub}
        csvHref={
          ready && hasYears
            ? exportUrl('trial-balance', { from: range.from, to: range.to }, 'csv')
            : undefined
        }
      />

      {!ready ? (
        <Loading query={years} />
      ) : !hasYears ? (
        <NoFiscalYear />
      ) : (
        <>
          <RangeBar range={range} onChange={setRange} years={years.data ?? []} />
          {!tb.data ? (
            <Loading query={tb} />
          ) : tb.data.classes.length === 0 ? (
            <EmptyReport />
          ) : (
            <section className="card table-card report-card" aria-label={t.trialBalance.title}>
              <div className="report-caption">
                <span>{t.rangeLabel(formatDate(range.from), formatDate(range.to))}</span>
                {balanced && (
                  <span className="report-check">
                    <Icon name="check" size={16} />
                    {t.balanced}
                  </span>
                )}
              </div>
              <div className="report-scroll">
                <table className="data-table report-table trial-balance">
                  <thead>
                    <tr className="group-row">
                      <th scope="colgroup" colSpan={2} />
                      <th scope="colgroup" colSpan={2} className="col-group-start">
                        {t.opening}
                      </th>
                      <th scope="colgroup" colSpan={2} className="col-group-start">
                        {t.movements}
                      </th>
                      <th scope="colgroup" colSpan={2} className="col-group-start">
                        {t.closing}
                      </th>
                    </tr>
                    <tr>
                      <th scope="col">{t.colAccount}</th>
                      <th scope="col">{t.colAccountLabel}</th>
                      {[0, 1, 2].map((i) => (
                        <Fragment key={i}>
                          <th scope="col" className="amount col-group-start">
                            {t.debit}
                          </th>
                          <th scope="col" className="amount">
                            {t.credit}
                          </th>
                        </Fragment>
                      ))}
                    </tr>
                  </thead>
                  {tb.data.classes.map((c) => (
                    <tbody key={c.class}>
                      <tr className="class-row">
                        <th scope="rowgroup" colSpan={8}>
                          <span className="num">{c.class}</span> {c.label}
                        </th>
                      </tr>
                      {c.rows.map((r) => (
                        <tr
                          key={r.accountId}
                          className="row-link"
                          onClick={() => navigate(ledgerLink(r.accountId))}
                        >
                          <td className="num account-code">
                            <Link
                              to={ledgerLink(r.accountId)}
                              onClick={(e) => e.stopPropagation()}
                              aria-label={t.trialBalance.openLedger(r.code)}
                            >
                              {r.code}
                            </Link>
                          </td>
                          <td className="account-label">{r.label}</td>
                          <Amounts a={r} />
                        </tr>
                      ))}
                      <tr className="subtotal-row">
                        <th scope="row" colSpan={2}>
                          {t.subtotal(c.class)}
                        </th>
                        <Amounts a={c.subtotal} strong />
                      </tr>
                    </tbody>
                  ))}
                  <tfoot>
                    <tr>
                      <th scope="row" colSpan={2}>
                        {t.total}
                      </th>
                      <Amounts a={tb.data.totals} strong />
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
