import { upcomingDeadlines, type Deadline } from '@compta/domain';
import { Icon } from '../../components/Icon';
import { fr } from '../../i18n/fr';
import { formatDate } from '../../lib/format';
import { monthName } from '../../lib/deadline';
import { periodName } from './queries';

const t = fr.dashboard;
/** A deadline this close is flagged as urgent. */
const URGENT_DAYS = 5;

const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const asDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
};
const longDate = (iso: string) => {
  const d = asDate(iso);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${monthName(d.getMonth())} ${d.getFullYear()}`;
};
const title = (d: Deadline) => {
  const name = t.deadlineName[d.code](periodName(d.period));
  return `${name[0]!.toUpperCase()}${name.slice(1)}`;
};

/** The due month as a track: where today is, and the due day. */
function MonthTrack({ today, due }: { today: string; due: string }) {
  const dueDate = asDate(due);
  const daysInMonth = new Date(dueDate.getFullYear(), dueDate.getMonth() + 1, 0).getDate();
  const sameMonth = today.slice(0, 7) === due.slice(0, 7);
  const todayPct = sameMonth ? ((Number(today.slice(8)) - 0.5) / daysInMonth) * 100 : 0;
  const dueDay = dueDate.getDate();
  const duePct = ((dueDay - 0.5) / daysInMonth) * 100;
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
          {dueDay}
        </span>
        <span>{daysInMonth}</span>
      </div>
    </div>
  );
}

/** The next tax and legal deadlines: the nearest one with its countdown, then four more. */
export function Deadlines({ today }: { today: string }) {
  const [next, ...later] = upcomingDeadlines(today, undefined, 5);
  if (!next) return null;
  const urgent = next.daysLeft <= URGENT_DAYS;
  return (
    <section
      className="card tva deadlines"
      data-urgent={urgent || undefined}
      aria-labelledby="deadlines-title"
    >
      <div className="card-head">
        <h2 id="deadlines-title">{t.deadlines.title}</h2>
        {urgent && <span className="badge badge-warn">{t.tvaUrgent}</span>}
      </div>
      <h3 className="deadline-next">{title(next)}</h3>
      <p className="tva-count">
        <span className="tva-days num">{t.tvaDays(next.daysLeft)}</span>
        <span className="tva-left">{t.tvaLeft(next.daysLeft)}</span>
      </p>
      <MonthTrack today={today} due={next.dueDate} />
      <p className="tva-due">
        <Icon name="calendar" size={16} />
        {t.tvaDue(longDate(next.dueDate))}
      </p>
      {later.length > 0 && (
        <>
          <h3 id="deadlines-later" className="visually-hidden">
            {t.deadlines.later}
          </h3>
          <ul className="deadline-list" aria-labelledby="deadlines-later">
            {later.map((d) => (
              <li key={`${d.code}-${d.dueDate}`}>
                <span>{title(d)}</span>
                <span className="num">{formatDate(d.dueDate)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="deadline-note">{t.deadlines.note}</p>
    </section>
  );
}
