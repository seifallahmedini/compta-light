import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../api/client';
import { useMe } from '../auth/useMe';
import { Icon } from '../components/Icon';
import { fr } from '../i18n/fr';
import { MONTHLY_DUE_DAY, monthName, monthlyDeadline } from '../lib/deadline';
import { entriesQueryKey, fetchEntries } from './entries/queries';
import { fetchFiscalYears, fiscalYearsQueryKey } from './fiscal/queries';
import { fetchMembers, membersKey } from './members/queries';
import { TodoCard } from './dashboard/TodoCard';
import { Figures } from './dashboard/Figures';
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

/** The due month as a track: where today is, and the 28th. */
function MonthTrack({ today, due }: { today: Date; due: Date }) {
  const daysInMonth = new Date(due.getFullYear(), due.getMonth() + 1, 0).getDate();
  const sameMonth =
    today.getFullYear() === due.getFullYear() && today.getMonth() === due.getMonth();
  const todayPct = sameMonth ? ((today.getDate() - 0.5) / daysInMonth) * 100 : 0;
  const duePct = ((MONTHLY_DUE_DAY - 0.5) / daysInMonth) * 100;
  return (
    <div className="track" aria-hidden="true">
      <div className="track-bar">
        <span className="track-fill" style={{ width: `${todayPct}%` }} />
        {sameMonth && <span className="track-today" style={{ left: `${todayPct}%` }} />}
        <span className="track-due" style={{ left: `${duePct}%` }} />
      </div>
      <div className="track-labels">
        <span>1</span>
        <span className="track-due-label" style={{ left: `${duePct}%` }}>
          {MONTHLY_DUE_DAY}
        </span>
        <span>{daysInMonth}</span>
      </div>
    </div>
  );
}

export function Dashboard() {
  const t = fr.dashboard;
  const me = useMe().data;
  const company = useQuery({ queryKey: ['company'], queryFn: () => api<Company>('/company') });

  const today = new Date();
  const deadline = monthlyDeadline(today);
  const urgent = deadline.daysLeft <= 5;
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
  const name = company.data?.name ?? me?.tenant.name;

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
          {overview.data && <TodoCard dashboard={overview.data} />}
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
                    {state === 'next' && (
                      <span className="step-tag step-tag-next">{t.nextStep}</span>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        </div>

        <div className="dash-side">
          <section
            className="card tva"
            data-urgent={urgent || undefined}
            aria-labelledby="tva-title"
          >
            <div className="card-head">
              <h2 id="tva-title">{t.tvaTitle(monthName(deadline.declaredMonth.month))}</h2>
              {urgent && <span className="badge badge-warn">{t.tvaUrgent}</span>}
            </div>
            <p className="tva-count">
              <span className="tva-days num">{t.tvaDays(deadline.daysLeft)}</span>
              <span className="tva-left">{t.tvaLeft(deadline.daysLeft)}</span>
            </p>
            <MonthTrack today={today} due={deadline.dueDate} />
            <p className="tva-due">
              <Icon name="calendar" size={16} />
              {t.tvaDue(longDate(deadline.dueDate))}
            </p>
          </section>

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
                  {company.data?.matriculeFiscal ?? me?.tenant.matriculeFiscal}
                </dd>
              </div>
              <div>
                <dt>{t.companyRole}</dt>
                <dd>{me ? t.roles[me.role] : null}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
