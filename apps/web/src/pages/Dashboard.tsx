import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { useMe } from '../auth/useMe';
import { Icon } from '../components/Icon';
import { fr } from '../i18n/fr';
import { isoDay, monthName } from '../lib/deadline';
import { entriesQueryKey, fetchEntries } from './entries/queries';
import { fetchFiscalYears, fiscalYearsQueryKey } from './fiscal/queries';
import { fetchMembers, membersKey } from './members/queries';
import { TodoCard } from './dashboard/TodoCard';
import { Figures } from './dashboard/Figures';
import { Deadlines } from './dashboard/Deadlines';
import { fetchSystemAccounts, systemAccountsQueryKey } from './chart/queries';
import { dashboardQueryKey, fetchDashboard } from './dashboard/queries';

interface Company {
  id: string;
  name: string;
  matriculeFiscal: string;
}

const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const longDate = (d: Date) =>
  `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${monthName(d.getMonth())} ${d.getFullYear()}`;

export function Dashboard() {
  const t = fr.dashboard;
  const me = useMe().data;
  const company = useQuery({ queryKey: ['company'], queryFn: () => api<Company>('/company') });

  const today = new Date();
  const [reviewSetup, setReviewSetup] = useState(false);
  const fiscalYears = useQuery({ queryKey: fiscalYearsQueryKey, queryFn: fetchFiscalYears });
  const hasFiscalYear = (fiscalYears.data?.length ?? 0) > 0;
  const posted = useQuery({
    queryKey: [...entriesQueryKey, { status: 'posted' }],
    queryFn: () => fetchEntries({ status: 'posted' }),
  });
  const hasEntries = (posted.data?.length ?? 0) > 0;
  const members = useQuery({ queryKey: membersKey, queryFn: fetchMembers });
  const overview = useQuery({ queryKey: dashboardQueryKey, queryFn: fetchDashboard });
  const system = useQuery({ queryKey: systemAccountsQueryKey, queryFn: fetchSystemAccounts });
  const roles = Object.fromEntries((system.data ?? []).map((s) => [s.role, s.accountId]));
  const hasAccountant = (members.data?.members.length ?? 0) > 1;
  const steps = t.setup.map((step, i) => ({
    ...step,
    // Checking the chart (step 3) can't be detected: it counts as done once entries are posted.
    done:
      step.done ||
      (i === 1 && hasFiscalYear) ||
      ((i === 2 || i === 3) && hasEntries) ||
      (i === 4 && hasAccountant),
  }));
  const doneCount = steps.filter((s) => s.done).length;
  const nextIndex = steps.findIndex((s) => !s.done);
  const firstName = me?.user.fullName?.split(' ')[0];
  const name = company.data?.name ?? me?.tenant?.name;

  const setupDone = doneCount === steps.length;
  const stepList = (
    <ol className="steps">
      {steps.map((step, i) => {
        const state = step.done ? 'done' : i === nextIndex ? 'next' : 'later';
        return (
          <li key={step.title} className="step" data-state={state}>
            <span className="step-marker" aria-hidden="true">
              {step.done ? <Icon name="check" size={14} /> : i + 1}
            </span>
            <div className="step-body">
              <p className="step-title">
                {step.title}
                <span className="visually-hidden">
                  {' '}
                  ({step.done ? t.done : state === 'next' ? t.nextStep : t.upcoming})
                </span>
              </p>
              {state !== 'later' && <p className="step-text">{step.text}</p>}
              {!step.done && 'extraHref' in step && step.extraHref && (
                <Link className="step-action step-action-quiet" to={step.extraHref}>
                  {step.extraAction}
                </Link>
              )}
              {state === 'next' &&
                ('href' in step && step.href ? (
                  <Link className="step-action" to={step.href}>
                    {step.action}
                  </Link>
                ) : (
                  <p className="step-soon">{t.availableSoon}</p>
                ))}
            </div>
            {state === 'done' && <span className="step-tag">{t.done}</span>}
            {state === 'next' && <span className="step-tag step-tag-next">{t.nextStep}</span>}
          </li>
        );
      })}
    </ol>
  );
  const checklist = (
    <section className="card onboarding" aria-labelledby="onboarding-title">
      <div className="card-head">
        <h2 id="onboarding-title">{t.onboardingTitle}</h2>
        <span className="badge">{t.onboardingProgress(doneCount, steps.length)}</span>
      </div>
      <div
        className="progress"
        role="progressbar"
        aria-label={t.onboardingTitle}
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={doneCount}
      >
        <span style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      {stepList}
    </section>
  );

  return (
    <div className="dashboard">
      <header className="page-head">
        <h1 className="page-title">{firstName ? t.greeting(firstName) : t.title}</h1>
        <p className="page-sub">
          {longDate(today)}
          {name ? `, ${name}` : ''}
        </p>
      </header>

      {overview.data && <Figures dashboard={overview.data} roles={roles} />}

      <div className="dash-grid">
        <div className="dash-main">
          {setupDone ? null : checklist}
          {overview.data && <TodoCard dashboard={overview.data} />}
          {setupDone && (
            <section className="card setup-done" aria-labelledby="setup-done-title">
              <div className="setup-done-head">
                <span className="todo-empty-mark" aria-hidden="true">
                  <Icon name="check" size={16} />
                </span>
                <h2 id="setup-done-title">{t.setupDone}</h2>
                <button
                  type="button"
                  className="link-button"
                  aria-expanded={reviewSetup}
                  onClick={() => setReviewSetup((v) => !v)}
                >
                  {t.setupReview}
                </button>
              </div>
              {reviewSetup && stepList}
            </section>
          )}
        </div>

        <div className="dash-side">
          <Deadlines today={isoDay(today)} />

          <section className="card" aria-labelledby="company-title">
            <div className="card-head">
              <h2 id="company-title">{t.companyTitle}</h2>
            </div>
            <dl className="facts">
              <div>
                <dt>{t.companyName}</dt>
                <dd>{name}</dd>
              </div>
              <div>
                <dt>{t.companyMf}</dt>
                <dd className="num">
                  {company.data?.matriculeFiscal ?? me?.tenant?.matriculeFiscal}
                </dd>
              </div>
              <div>
                <dt>{t.companyRole}</dt>
                <dd>{me?.role ? t.roles[me.role] : null}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
