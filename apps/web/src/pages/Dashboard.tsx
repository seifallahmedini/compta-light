import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { fr } from '../i18n/fr';
import { MONTHLY_DUE_DAY, monthName, monthlyDeadline } from '../lib/deadline';

interface Company {
  id: string;
  name: string;
  matriculeFiscal: string;
}

/** The month of the due date, as a strip of days: past days filled, today ringed, the 28th marked. */
function DeadlineStrip({ today, due }: { today: Date; due: Date }) {
  const t = fr.dashboard;
  const year = due.getFullYear();
  const month = due.getMonth();
  const days = new Date(year, month + 1, 0).getDate();
  const sameMonth = today.getFullYear() === year && today.getMonth() === month;
  // Weekday of the 1st, Monday = 0: used by the 7-column (week) layout on small screens.
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  return (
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
  );
}

export function Dashboard() {
  const t = fr.dashboard;
  // Prefetches the company through the tenant-scoped API (also the session check for this screen).
  useQuery({ queryKey: ['company'], queryFn: () => api<Company>('/company') });

  const today = new Date();
  const deadline = monthlyDeadline(today);
  const dueLabel = `${deadline.dueDate.getDate()} ${monthName(deadline.dueDate.getMonth())} ${deadline.dueDate.getFullYear()}`;

  return (
    <div className="dashboard">
      <h1 className="page-title">{t.title}</h1>

      <section className="deadline" aria-labelledby="deadline-title">
        <div className="deadline-text">
          <h2 id="deadline-title">
            {t.deadlineTitle(monthName(deadline.declaredMonth.month), deadline.declaredMonth.year)}
          </h2>
          <p>{t.deadlineDue(dueLabel)}</p>
        </div>
        <p className="deadline-count" data-urgent={deadline.daysLeft <= 5 || undefined}>
          {t.daysLeft(deadline.daysLeft)}
        </p>
        <DeadlineStrip today={today} due={deadline.dueDate} />
      </section>

      <section className="setup" aria-labelledby="setup-title">
        <h2 id="setup-title">{t.setupTitle}</h2>
        <p className="setup-intro">{t.setupIntro}</p>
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
  );
}
