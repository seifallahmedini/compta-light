import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Money, type YearEndForecastView } from '@compta/domain';
import { ApiError } from '../../api/client';
import { Icon } from '../../components/Icon';
import { Loading } from '../../components/Loading';
import { Modal } from '../../components/Modal';
import { MoneyInput } from '../../components/MoneyInput';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { monthName } from '../../lib/deadline';
import { formatAmount, formatDate } from '../../lib/format';
import {
  fetchForecast,
  fetchMissing,
  forecastQueryKey,
  missingQueryKey,
  savePreviousIs,
} from './queries';
import { explainForecast, nextActions } from './explainForecast';

const t = fr.owner.taxes;

/** "25 mars 2028". */
const longDate = (iso: string) =>
  `${Number(iso.slice(8, 10))} ${monthName(Number(iso.slice(5, 7)) - 1)} ${iso.slice(0, 4)}`;
const rate = (bp: number | undefined) => `${((bp ?? 0) / 100).toLocaleString('fr-FR')} %`;
const dt = (v: string) => `${formatAmount(v)} DT`;

function ruleOf(f: YearEndForecastView, code: string) {
  return f.rules.find((r) => r.code === code);
}

/** The headline: one amount, and the strip of what it is made of. */
function SetAside({ f }: { f: YearEndForecastView }) {
  const parts = [
    { key: 'instalments', label: t.parts.instalments, value: f.toSetAside.instalments },
    {
      key: 'balance',
      label: t.parts.balance(longDate(f.balanceDueDate)),
      value: f.toSetAside.balance,
    },
    { key: 'tva', label: t.parts.tva, value: f.toSetAside.tva },
  ];
  const total = Money.fromString(f.toSetAside.total);
  const share = (v: string) =>
    total.isZero() ? 0 : Number((Money.fromString(v).millimes * 1000n) / total.millimes) / 10;
  return (
    <section className="set-aside" aria-labelledby="set-aside-title">
      <h2 id="set-aside-title" className="set-aside-label">
        {t.setAside}
      </h2>
      <p className="set-aside-amount num">{dt(f.toSetAside.total)}</p>
      <div className="set-aside-strip" aria-hidden="true">
        {parts.map((p) =>
          share(p.value) > 0 ? (
            <span key={p.key} data-part={p.key} style={{ flexGrow: share(p.value) }} />
          ) : null,
        )}
      </div>
      <dl className="set-aside-parts">
        {parts.map((p) => (
          <div key={p.key} data-part={p.key}>
            <dt>{p.label}</dt>
            <dd className="num">{dt(p.value)}</dd>
          </div>
        ))}
      </dl>
      <p className="set-aside-note">{t.setAsideNote}</p>
    </section>
  );
}

function YearCard({ f }: { f: YearEndForecastView }) {
  const isRule = ruleOf(f, 'IS_RATE');
  const min = ruleOf(f, 'MINIMUM_TAX_RATE');
  const minFloor = ruleOf(f, 'MINIMUM_TAX_FLOOR');
  const css = ruleOf(f, 'CSS_RATE');
  const cssFloor = ruleOf(f, 'CSS_FLOOR');
  const result = Money.fromString(f.result);
  const balance = Money.fromString(f.balance);
  return (
    <section className="card tax-year" aria-labelledby="tax-year-title">
      <div className="card-head">
        <h2 id="tax-year-title">{t.yearTitle(f.yearEnd.slice(0, 4))}</h2>
      </div>
      <table className="tax-lines">
        <tbody>
          <tr>
            <th scope="row">{t.rows.turnover}</th>
            <td className="num">{dt(f.turnoverHt)}</td>
          </tr>
          <tr>
            <th scope="row">
              {t.rows.result} ({result.isNegative() ? t.rows.loss : t.rows.profit})
            </th>
            <td className="num">{dt(f.result)}</td>
          </tr>
          <tr data-applied={f.applied === 'IS' || undefined}>
            <th scope="row">{t.rows.is(rate(isRule?.rateBp))}</th>
            <td className="num">{dt(f.is)}</td>
          </tr>
          <tr data-applied={f.applied === 'MINIMUM' || undefined}>
            <th scope="row">{t.rows.minimum(rate(min?.rateBp), dt(minFloor?.amount ?? '0'))}</th>
            <td className="num">{dt(f.minimumTax)}</td>
          </tr>
          <tr className="tax-lines-note">
            <td colSpan={2}>{t.applied[f.applied]}</td>
          </tr>
          <tr>
            <th scope="row">{t.rows.css(rate(css?.rateBp), dt(cssFloor?.amount ?? '0'))}</th>
            <td className="num">{dt(f.css)}</td>
          </tr>
          <tr>
            <th scope="row">{t.rows.rs}</th>
            <td className="num">− {dt(f.rsSuffered)}</td>
          </tr>
          <tr>
            <th scope="row">{t.rows.instalments}</th>
            <td className="num">− {dt(f.instalmentCredit)}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">
              {balance.isNegative() ? t.rows.surplus : t.rows.balance(longDate(f.balanceDueDate))}
            </th>
            <td className="num">{dt(balance.abs().toString())}</td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}

function PreviousIsDialog({ f, onClose }: { f: YearEndForecastView; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [value, setValue] = useState<string | null>(f.previousIs);
  const save = useMutation({
    mutationFn: (v: string | null) => savePreviousIs(f.fiscalYearId, v),
    onSuccess: () => {
      toast(t.saved);
      void queryClient.invalidateQueries({ queryKey: forecastQueryKey });
      onClose();
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : fr.errors.generic, 'error'),
  });
  return (
    <Modal title={t.previousIsTitle} text={t.previousIsText} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (value) save.mutate(value);
        }}
      >
        <div className="field">
          <label htmlFor="previous-is">{t.previousIsLabel}</label>
          <MoneyInput
            id="previous-is"
            className="money-input"
            value={value}
            onChange={setValue}
            autoFocus
          />
        </div>
        <div className="modal-actions">
          <button
            type="button"
            className="button-secondary"
            disabled={save.isPending}
            onClick={() => save.mutate(null)}
          >
            {t.firstYearChoice}
          </button>
          <button type="submit" className="button-primary" disabled={!value || save.isPending}>
            {t.save}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function InstalmentsCard({ f }: { f: YearEndForecastView }) {
  const [editing, setEditing] = useState(false);
  const nextDue = f.instalments.find((i) => i.status !== 'paid');
  return (
    <section className="card tax-instalments" aria-labelledby="instalments-title">
      <div className="card-head">
        <h2 id="instalments-title">{t.instalmentsTitle}</h2>
        {f.previousIs && (
          <button type="button" className="link-button" onClick={() => setEditing(true)}>
            {t.changePreviousIs}
          </button>
        )}
      </div>
      {f.instalments.length === 0 ? (
        <div className="tax-first-year">
          <p>{t.firstYear}</p>
          <button type="button" className="button-secondary" onClick={() => setEditing(true)}>
            {t.enterPreviousIs}
          </button>
        </div>
      ) : (
        <>
          <p className="card-sub">{t.instalmentsSub(dt(f.previousIs ?? '0'))}</p>
          <ol className="instalments">
            {f.instalments.map((i, n) => (
              <li key={i.dueDate} data-status={i.status} data-next={i === nextDue || undefined}>
                <span className="instalment-date">
                  <span className="instalment-name">{t.instalmentName(n + 1)}</span>
                  <span className="num">{longDate(i.dueDate)}</span>
                </span>
                <span className="num instalment-amount">{dt(i.amount)}</span>
                <span className="instalment-status" data-status={i.status}>
                  {t.instalmentStatus[i.status]}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
      {editing && <PreviousIsDialog f={f} onClose={() => setEditing(false)} />}
    </section>
  );
}

function Rules({ f }: { f: YearEndForecastView }) {
  return (
    <details className="card tax-rules">
      <summary>{t.rulesTitle}</summary>
      <table className="data-table">
        <thead>
          <tr>
            <th>{t.rulesHead.rule}</th>
            <th className="num">{t.rulesHead.value}</th>
            <th>{t.rulesHead.since}</th>
            <th>{t.rulesHead.source}</th>
          </tr>
        </thead>
        <tbody>
          {f.rules.map((r) => (
            <tr key={r.code}>
              <td>{r.label}</td>
              <td className="num">{r.kind === 'rate' ? rate(r.rateBp) : dt(r.amount ?? '0')}</td>
              <td className="num">{formatDate(r.validFrom)}</td>
              <td>
                <a href={r.source} target="_blank" rel="noreferrer">
                  {t.sourceLink}
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** The figure explained in sentences, and what to do next. */
function Plain({ f }: { f: YearEndForecastView }) {
  const missing = useQuery({ queryKey: missingQueryKey, queryFn: fetchMissing });
  const actions = nextActions(f, missing.data?.length ?? 0);
  return (
    <div className="tax-plain">
      <section aria-labelledby="plain-title">
        <h2 id="plain-title" className="tax-plain-title">
          {t.plainTitle}
        </h2>
        <p className="tax-plain-text">{explainForecast(f).join(' ')}</p>
      </section>
      <section aria-labelledby="next-title">
        <h2 id="next-title" className="tax-plain-title">
          {t.nextTitle}
        </h2>
        {actions.length === 0 ? (
          <p className="tax-plain-text">{t.nothingToDo}</p>
        ) : (
          <ul className="tax-next">
            {actions.map((a) => (
              <li key={a.text}>{a.to ? <Link to={a.to}>{a.text}</Link> : a.text}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Year-end taxes in plain words: what to set aside now, and why. */
export function TaxForecastPage() {
  const [project, setProject] = useState(true);
  const forecast = useQuery({
    queryKey: [...forecastQueryKey, project],
    queryFn: () => fetchForecast(project),
  });
  const noYear =
    forecast.error instanceof ApiError && forecast.error.problem.code === 'NO_FISCAL_YEAR';
  const f = forecast.data;

  return (
    <div className="page">
      <header className="page-head page-head-actions">
        <div>
          <h1 className="page-title">{t.title}</h1>
          {f && <p className="page-sub">{t.sub(longDate(f.today))}</p>}
        </div>
        <fieldset className="segmented-field tax-view">
          <legend className="visually-hidden">{t.viewLabel}</legend>
          <div className="segmented segmented-2" role="radiogroup">
            {[true, false].map((p) => (
              <label key={String(p)} className="segment">
                <input
                  type="radio"
                  name="tax-view"
                  checked={project === p}
                  onChange={() => setProject(p)}
                />
                <span>{p ? t.projected : t.asIs}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </header>

      {noYear ? (
        <section className="card empty-state">
          <p>{t.noYear}</p>
          <Link to="/exercices?ouvrir=1" className="button-primary">
            {t.openYear}
          </Link>
        </section>
      ) : !f ? (
        <Loading query={forecast} />
      ) : (
        <>
          {f.projectionNote === 'TOO_EARLY' && (
            <p className="notice" role="note">
              <Icon name="alert" size={16} />
              {t.tooEarly}
            </p>
          )}
          <SetAside f={f} />
          <Plain f={f} />
          <div className="tax-grid">
            <YearCard f={f} />
            <InstalmentsCard f={f} />
          </div>
          <Rules f={f} />
        </>
      )}
    </div>
  );
}
