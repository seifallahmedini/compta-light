import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { useMe } from '../auth/useMe';
import { fr } from '../i18n/fr';
import { MONTHLY_DUE_DAY, monthName, monthlyDeadline } from '../lib/deadline';

interface Company {
  id: string;
  name: string;
  matriculeFiscal: string;
}

/** The month of the due date, as a strip of days: past days filled, today ringed, the 28th lit. */
function DeadlineStrip({ today, due }: { today: Date; due: Date }) {
  const t = fr.dashboard;
  const year = due.getFullYear();
  const month = due.getMonth();
  const days = new Date(year, month + 1, 0).getDate();
  const sameMonth = today.getFullYear() === year && today.getMonth() === month;
  // Weekday of the 1st, Monday = 0: used by the 7-column (week) layout on small screens.
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  return (
    <>
      <div className="strip-weekdays" aria-hidden="true">
        {['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <ol
        className="strip"
        aria-label={t.calendarLabel(monthName(month))}
        style={{ '--offset': offset } as React.CSSProperties}
      >
        {Array.from({ length: days }, (_, i) => {
          const day = i + 1;
          const isToday = sameMonth && day === today.getDate();
          const isDue = day === MONTHLY_DUE_DAY;
          const isPast = sameMonth && day < today.getDate();
          return (
            <li
              key={day}
              className="strip-day num"
              data-past={isPast || undefined}
              data-today={isToday || undefined}
              data-due={isDue || undefined}
              aria-current={isToday ? 'date' : undefined}
              title={isDue ? t.dueDay : isToday ? t.today : undefined}
            >
              {day}
            </li>
          );
        })}
      </ol>
    </>
  );
}

export function Dashboard() {
  const t = fr.dashboard;
  const me = useMe().data;
  // Tenant-scoped call: also the session check for this screen.
  useQuery({ queryKey: ['company'], queryFn: () => api<Company>('/company') });

  const today = new Date();
  const deadline = monthlyDeadline(today);
  const due = deadline.dueDate;
  const dueShort = `${due.getDate()} ${monthName(due.getMonth())}`;
  const dueLong = `${dueShort} ${due.getFullYear()}`;
  const declared = monthName(deadline.declaredMonth.month);
  const doneCount = t.setup.filter((s) => s.done).length;
  const firstName = me?.user.fullName?.split(' ')[0];

  return (
    <div className="dashboard">
      <header className="page-head">
        <h1 className="page-title">{t.title}</h1>
        {firstName && <p className="page-sub">{t.greeting(firstName)}</p>}
      </header>

      <section className="kpis" aria-label="Indicateurs">
        <article className="kpi kpi-accent" data-urgent={deadline.daysLeft <= 5 || undefined}>
          <h2 className="kpi-label">{t.kpiDeclaration}</h2>
          <p className="kpi-value num">{t.kpiDays(deadline.daysLeft)}</p>
          <p className="kpi-sub">{t.kpiDeclarationSub(declared, dueShort)}</p>
        </article>
        <article className="kpi">
          <h2 className="kpi-label">{t.kpiSetup}</h2>
          <p className="kpi-value num">
            {doneCount}
            <span className="kpi-of">/{t.setup.length}</span>
          </p>
          <div
            className="progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={t.setup.length}
            aria-valuenow={doneCount}
            aria-label={t.kpiSetup}
          >
            <span style={{ width: `${(doneCount / t.setup.length) * 100}%` }} />
          </div>
          <p className="kpi-sub">{t.kpiSetupSub(doneCount, t.setup.length)}</p>
        </article>
        <article className="kpi">
          <h2 className="kpi-label">{t.kpiYear}</h2>
          <p className="kpi-value">{t.kpiYearValue}</p>
          <p className="kpi-sub">{t.kpiYearSub}</p>
        </article>
      </section>

      <div className="dash-grid">
        <section className="panel deadline" aria-labelledby="deadline-title">
          <div className="panel-head">
            <div>
              <h2 id="deadline-title">{t.deadlineTitle(declared, deadline.declaredMonth.year)}</h2>
              <p className="panel-sub">{t.deadlineDue(dueLong)}</p>
            </div>
            <p className="deadline-count" data-urgent={deadline.daysLeft <= 5 || undefined}>
              {t.daysLeft(deadline.daysLeft)}
            </p>
          </div>
          <DeadlineStrip today={today} due={due} />
        </section>

        <section className="panel setup" aria-labelledby="setup-title">
          <h2 id="setup-title">{t.setupTitle}</h2>
          <p className="panel-sub">{t.setupIntro}</p>
          <ol className="setup-list">
            {t.setup.map((step) => (
              <li key={step.title} data-done={step.done || undefined}>
                <span className="setup-title">{step.title}</span>
                <span className="setup-state">{step.done ? t.done : t.upcoming}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
