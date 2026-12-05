import { useQuery } from '@tanstack/react-query';
import { Loading } from '../../components/Loading';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  Money,
  formatMf,
  type MonthTaxSummary,
  type TaxRow,
  type WithholdingRow,
} from '@compta/domain';
import { useMe } from '../../auth/useMe';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { monthlyDeadline } from '../../lib/deadline';
import { formatAmount } from '../../lib/format';
import { LockDialog, UnlockDialog } from './LockDialogs';
import {
  dueDateOf,
  fetchTaxSummary,
  monthLabel,
  shiftMonth,
  taxSummaryKey,
  taxSummaryPdfUrl,
} from './queries';

const t = fr.declaration;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const longDate = (d: Date) =>
  d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/** The month being declared now (the one whose return is due next). */
function currentDeclarationMonth(today = new Date()): string {
  const { year, month } = monthlyDeadline(today).declaredMonth;
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

/** Plain figure for a tax form field: no thousands separator, comma decimals. */
const copyText = (value: string) => formatAmount(value).replace(/[\s\u00a0\u202f]/g, '');

function CopyButton({ value, what }: { value: string; what: string }) {
  const toast = useToast();
  return (
    <button
      type="button"
      className="icon-button copy-button"
      aria-label={t.copy(what)}
      title={t.copy(what)}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(copyText(value));
          toast(t.copied(copyText(value)));
        } catch {
          toast(t.copyFailed, 'error');
        }
      }}
    >
      <Icon name="copy" size={15} />
    </button>
  );
}

function Figure({
  label,
  value,
  sign,
  strong,
}: {
  label: string;
  value: string;
  sign?: '+' | '−';
  strong?: boolean;
}) {
  return (
    <div className={`figure${strong ? ' figure-strong' : ''}`}>
      <dt>{label}</dt>
      <dd>
        <span className="figure-sign" aria-hidden="true">
          {sign ?? ''}
        </span>
        <span className="num">{formatAmount(value)}</span>
        <CopyButton value={value} what={label} />
      </dd>
    </div>
  );
}

function ReadyPanel({ data }: { data: MonthTaxSummary }) {
  const s = data.summary;
  const due = Money.fromString(s.tva.due);
  const credit = Money.fromString(s.tva.newCredit);
  const total = due
    .add(Money.fromString(s.withholding.withheldTotal))
    .add(Money.fromString(s.stampDuty));
  return (
    <section className="card ready-panel" aria-labelledby="ready-title">
      <div className="ready-head">
        <h2 id="ready-title">{t.ready}</h2>
        <span className="ready-month">{monthLabel(s.month)}</span>
      </div>
      <dl className="figures">
        <Figure label={t.collected} value={s.tva.collectedTotal} />
        <Figure label={t.deductible} value={s.tva.deductibleTotal} sign="−" />
        <Figure
          label={
            data.previousCreditMonth
              ? t.previousCreditFrom(monthLabel(data.previousCreditMonth))
              : t.previousCredit
          }
          value={s.tva.previousCredit}
          sign="−"
        />
        {credit.isPositive() ? (
          <div className="figure figure-result figure-credit">
            <dt>{t.newCredit}</dt>
            <dd>
              <span className="figure-sign" aria-hidden="true" />
              <span className="num">{formatAmount(s.tva.newCredit)}</span>
              <CopyButton value={s.tva.newCredit} what={t.newCredit} />
            </dd>
          </div>
        ) : (
          <div className="figure figure-result">
            <dt>{t.tvaDue}</dt>
            <dd>
              <span className="figure-sign" aria-hidden="true">
                =
              </span>
              <span className="num">{formatAmount(s.tva.due)}</span>
              <CopyButton value={s.tva.due} what={t.tvaDue} />
            </dd>
          </div>
        )}
        <Figure label={t.withheld} value={s.withholding.withheldTotal} />
        <Figure label={t.stampDuty} value={s.stampDuty} />
      </dl>
      <div className="ready-total">
        <span>{t.totalDue}</span>
        <strong className="num">
          {formatAmount(total.toString())} <small>DT</small>
        </strong>
        <CopyButton value={total.toString()} what={t.totalDue} />
      </div>
      {credit.isPositive() && (
        <p className="ready-note">{t.creditNote(formatAmount(s.tva.newCredit))}</p>
      )}
    </section>
  );
}

function TvaTable({ groups, empty }: { groups: [string | null, TaxRow[]][]; empty: string }) {
  const rows = groups.flatMap(([, r]) => r);
  if (!rows.length) return <p className="empty-line">{empty}</p>;
  const sum = (k: 'base' | 'tax') => Money.sum(rows.map((r) => Money.fromString(r[k]))).toString();
  return (
    <table className="data-table tax-table">
      <thead>
        <tr>
          <th scope="col">{t.colRate}</th>
          <th scope="col" className="amount">
            {t.colBase}
          </th>
          <th scope="col" className="amount">
            {t.colTax}
          </th>
        </tr>
      </thead>
      {groups
        .filter(([, r]) => r.length)
        .map(([label, r]) => (
          <tbody key={label ?? 'all'}>
            {label && (
              <tr className="tax-group">
                <th scope="rowgroup" colSpan={3}>
                  {label}
                </th>
              </tr>
            )}
            {r.map((row) => (
              <tr key={row.code}>
                <td>{row.label}</td>
                <td className="amount num">{formatAmount(row.base)}</td>
                <td className="amount num">{formatAmount(row.tax)}</td>
              </tr>
            ))}
          </tbody>
        ))}
      {rows.length > 1 && (
        <tfoot>
          <tr>
            <th scope="row">{t.colTotal}</th>
            <td className="amount num">{formatAmount(sum('base'))}</td>
            <td className="amount num">{formatAmount(sum('tax'))}</td>
          </tr>
        </tfoot>
      )}
    </table>
  );
}

function WithholdingTable({ rows, total }: { rows: WithholdingRow[]; total: string }) {
  return (
    <table className="data-table tax-table">
      <thead>
        <tr>
          <th scope="col">{t.colPartner}</th>
          <th scope="col">{t.colMf}</th>
          <th scope="col" className="amount">
            {t.colBaseTtc}
          </th>
          <th scope="col" className="amount">
            {t.colWithheld}
          </th>
        </tr>
      </thead>
      {rows.map((r) => (
        <tbody key={r.code}>
          <tr className="tax-group">
            <th scope="rowgroup" colSpan={2}>
              {r.label}
              <span className="row-count">{t.partners(r.partners.length)}</span>
            </th>
            <td className="amount num">{formatAmount(r.base)}</td>
            <td className="amount num">{formatAmount(r.amount)}</td>
          </tr>
          {r.partners.map((p) => (
            <tr key={p.partnerId ?? 'none'}>
              <td>{p.name ?? <span className="muted">{t.noPartner}</span>}</td>
              <td className="num muted">{p.mf ? formatMf(p.mf) : ''}</td>
              <td className="amount num">{formatAmount(p.base)}</td>
              <td className="amount num">{formatAmount(p.amount)}</td>
            </tr>
          ))}
        </tbody>
      ))}
      <tfoot>
        <tr>
          <th scope="row" colSpan={3}>
            {t.colTotal}
          </th>
          <td className="amount num">{formatAmount(total)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

function Warnings({ data }: { data: MonthTaxSummary }) {
  if (!data.summary.warnings.length) return null;
  return (
    <ul className="decl-warnings" role="list">
      {data.summary.warnings.map((w, i) => (
        <li key={i} className="alert alert-warning">
          <Icon name="alert" size={16} />
          <span>
            {w.code === 'UNTAGGED_TVA'
              ? t.untagged(w.lines, formatAmount(w.amount))
              : t.mismatch(w.taxCode, formatAmount(w.actual), formatAmount(w.expected))}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function DeclarationPage() {
  const [search, setSearch] = useSearchParams();
  const param = search.get('mois');
  const month = param && MONTH_RE.test(param) ? param : currentDeclarationMonth();
  const setMonth = (m: string) => setSearch({ mois: m }, { replace: true });
  const me = useMe().data;
  const [dialog, setDialog] = useState<'lock' | 'unlock' | null>(null);

  const q = useQuery({
    queryKey: taxSummaryKey(month),
    queryFn: () => fetchTaxSummary(month),
    placeholderData: (prev) => prev,
  });
  const data = q.data?.summary.month === month ? q.data : undefined;
  const s = data?.summary;
  const period = data?.period;
  const locked = period?.status === 'locked';
  const label = monthLabel(month);

  return (
    <div className="page page-wide declaration">
      <header className="page-head page-head-actions">
        <div>
          <h1 className="page-title">{t.title}</h1>
          <p className="page-sub">{t.sub(longDate(dueDateOf(month)))}</p>
        </div>
        <div className="head-actions">
          <div className="month-stepper" role="group" aria-label={t.monthPicker}>
            <button
              type="button"
              className="icon-button icon-flip"
              aria-label={t.prevMonth}
              onClick={() => setMonth(shiftMonth(month, -1))}
            >
              <Icon name="chevronRight" size={16} />
            </button>
            <span className="month-label" aria-live="polite">
              {label}
            </span>
            <button
              type="button"
              className="icon-button"
              aria-label={t.nextMonth}
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <Icon name="chevronRight" size={16} />
            </button>
          </div>
          {period && (
            <a
              className="button-secondary button-icon"
              href={taxSummaryPdfUrl(month)}
              download
              aria-label={t.exportPdf}
            >
              <Icon name="download" size={16} />
              PDF
            </a>
          )}
        </div>
      </header>

      {!data || !s ? (
        <Loading query={q} />
      ) : !period ? (
        <div className="card empty-state">
          <Icon name="calendar" size={22} />
          <p>{t.noPeriod}</p>
          <Link className="button-secondary" to="/exercices">
            {t.noPeriodAction}
          </Link>
        </div>
      ) : (
        <>
          <div className="decl-status" data-locked={locked || undefined}>
            <span className="decl-status-text">
              <Icon name={locked ? 'lock' : 'pen'} size={16} />
              {locked
                ? `${t.statusLocked(longDate(new Date(period.lockedAt!)))}${
                    period.lockedBy === me?.user.id ? ` ${t.lockedByYou}` : ''
                  }`
                : t.statusOpen}
            </span>
            {!locked && data.draftCount > 0 && (
              <span className="decl-drafts">
                {t.drafts(data.draftCount)}
                <Link to="/ecritures?statut=brouillon">{t.seeDrafts}</Link>
              </span>
            )}
            <span className="decl-status-action">
              {locked ? (
                me?.role === 'owner' && (
                  <button
                    type="button"
                    className="button-secondary button-small button-icon"
                    onClick={() => setDialog('unlock')}
                  >
                    <Icon name="unlock" size={15} />
                    {t.unlock}
                  </button>
                )
              ) : (
                <button
                  type="button"
                  className="button-primary button-small button-icon"
                  onClick={() => setDialog('lock')}
                >
                  <Icon name="lock" size={15} />
                  {t.lock(label.split(' ')[0]!)}
                </button>
              )}
            </span>
          </div>

          <Warnings data={data} />

          <div className="decl-layout">
            <div className="decl-details">
              <section className="card table-card" aria-labelledby="collected-title">
                <div className="card-head">
                  <h2 id="collected-title">{t.collectedTitle}</h2>
                </div>
                <TvaTable groups={[[null, s.tva.collected]]} empty={t.noSales} />
              </section>

              <section className="card table-card" aria-labelledby="deductible-title">
                <div className="card-head">
                  <h2 id="deductible-title">{t.deductibleTitle}</h2>
                </div>
                <TvaTable
                  groups={[
                    [t.goods, s.tva.deductible],
                    [t.fixedAssets, s.tva.deductibleFixedAssets],
                  ]}
                  empty={t.noPurchases}
                />
              </section>

              <section className="card table-card" aria-labelledby="withheld-title">
                <div className="card-head">
                  <div>
                    <h2 id="withheld-title">{t.withheldTitle}</h2>
                    <p className="card-sub">{t.withheldSub}</p>
                  </div>
                </div>
                {s.withholding.withheld.length ? (
                  <WithholdingTable
                    rows={s.withholding.withheld}
                    total={s.withholding.withheldTotal}
                  />
                ) : (
                  <p className="empty-line">{t.noWithholding}</p>
                )}
              </section>

              {s.withholding.suffered.length > 0 && (
                <section className="card table-card" aria-labelledby="suffered-title">
                  <div className="card-head">
                    <div>
                      <h2 id="suffered-title">{t.sufferedTitle}</h2>
                      <p className="card-sub">{t.sufferedSub}</p>
                    </div>
                  </div>
                  <WithholdingTable
                    rows={s.withholding.suffered}
                    total={s.withholding.sufferedTotal}
                  />
                </section>
              )}
            </div>

            <aside className="decl-aside">
              <ReadyPanel data={data} />
            </aside>
          </div>

          {dialog === 'lock' && (
            <LockDialog month={month} periodId={period.id} onClose={() => setDialog(null)} />
          )}
          {dialog === 'unlock' && (
            <UnlockDialog month={month} periodId={period.id} onClose={() => setDialog(null)} />
          )}
        </>
      )}
    </div>
  );
}
