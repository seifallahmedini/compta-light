import { useQuery } from '@tanstack/react-query';
import { useState, type DragEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { DEFAULT_DEADLINE_PROFILE, upcomingDeadlines } from '@compta/domain';
import { ApiError } from '../../api/client';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { isoDay } from '../../lib/deadline';
import { periodName } from '../dashboard/queries';
import { formatAmount } from '../../lib/format';
import { useDocumentsRefresh } from './ConfirmDocumentSheet';
import { longDate, nextActions } from './explainForecast';
import { monthAction } from './explainMonth';
import {
  documentsQueryKey,
  fetchDocuments,
  fetchForecast,
  fetchMissing,
  fetchMonth,
  fetchMonths,
  forecastQueryKey,
  missingQueryKey,
  monthsQueryKey,
  uploadDocument,
} from './queries';

const t = fr.owner.home;
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.xml,application/pdf,image/jpeg,image/png,text/xml';

/** The owner's home: what to set aside, what is waiting, the next dates, what to do now. */
export function OwnerHomePage() {
  const toast = useToast();
  const navigate = useNavigate();
  const refresh = useDocumentsRefresh();
  const today = isoDay(new Date());
  const forecast = useQuery({
    queryKey: [...forecastQueryKey, true],
    queryFn: () => fetchForecast(true),
    retry: false,
  });
  const inbox = useQuery({
    queryKey: [...documentsQueryKey, 'inbox'],
    queryFn: () => fetchDocuments('inbox'),
  });
  const missing = useQuery({ queryKey: missingQueryKey, queryFn: fetchMissing });
  const [dragging, setDragging] = useState(false);
  const f = forecast.data;
  const noYear =
    forecast.error instanceof ApiError && forecast.error.problem.code === 'NO_FISCAL_YEAR';

  const dates = upcomingDeadlines(
    today,
    { ...DEFAULT_DEADLINE_PROFILE, instalmentsDue: Boolean(f?.instalments.length) },
    2,
  );
  // The month being declared: the latest one before the current month that is not closed yet.
  const months = useQuery({ queryKey: monthsQueryKey, queryFn: fetchMonths, retry: false });
  const declared = months.data?.months.slice(1).find((m) => !m.closed)?.month;
  const declaredDetail = useQuery({
    queryKey: [...monthsQueryKey, declared],
    queryFn: () => fetchMonth(declared!),
    enabled: Boolean(declared),
    retry: false,
  });
  const forecastAction = f ? nextActions(f, missing.data?.length ?? 0)[0] : undefined;
  const action = declaredDetail.data ? monthAction(declaredDetail.data) : forecastAction;

  const add = async (files: FileList) => {
    let done = 0;
    for (const file of Array.from(files)) {
      try {
        await uploadDocument(file);
        done++;
      } catch (e) {
        toast(e instanceof ApiError ? `${file.name} : ${e.message}` : fr.errors.generic, 'error');
      }
    }
    refresh();
    if (done)
      toast(t.added, 'success', { label: t.open, run: () => navigate('/gerant/documents') });
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) void add(e.dataTransfer.files);
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">{t.title}</h1>
      </header>

      <div className="home-grid">
        <section className="set-aside home-set-aside" aria-labelledby="home-set-aside">
          <h2 id="home-set-aside" className="set-aside-label">
            {t.setAside}
          </h2>
          {noYear ? (
            <p className="home-note">{t.noYear}</p>
          ) : f ? (
            <>
              <p className="set-aside-amount num">{formatAmount(f.toSetAside.total)} DT</p>
              <p className="home-note">{t.setAsideDue(longDate(f.balanceDueDate))}</p>
              <Link to="/gerant/impots" className="link-button">
                {t.seeTaxes}
              </Link>
            </>
          ) : (
            <p className="set-aside-amount num" aria-busy="true">
              …
            </p>
          )}
        </section>

        <section className="card home-todo" aria-labelledby="home-todo">
          <div className="card-head">
            <h2 id="home-todo">{t.todo}</h2>
          </div>
          <ul className="home-links">
            <li>
              <Link to="/gerant/documents">
                <Icon name="inbox" size={18} />
                {t.waiting(inbox.data?.length ?? 0)}
              </Link>
            </li>
            <li>
              <Link to="/gerant/documents?vue=manquants">
                <Icon name="paperclip" size={18} />
                {t.missing(missing.data?.length ?? 0)}
              </Link>
            </li>
          </ul>
          <label
            className="home-drop"
            data-dragging={dragging || undefined}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <input
              type="file"
              accept={ACCEPT}
              multiple
              className="visually-hidden"
              aria-label={t.drop}
              onChange={(e) => {
                if (e.target.files?.length) void add(e.target.files);
                e.target.value = '';
              }}
            />
            <Icon name="upload" size={18} />
            <span>
              <span className="home-drop-title">{t.drop}</span>
              <span className="home-drop-hint">{t.dropHint}</span>
            </span>
          </label>
        </section>

        <section className="card home-dates" aria-labelledby="home-dates">
          <div className="card-head">
            <h2 id="home-dates">{t.dates}</h2>
          </div>
          <ul className="home-date-list">
            {dates.map((d) => (
              <li key={`${d.code}-${d.period}`}>
                <span className="home-date num">{longDate(d.dueDate)}</span>
                <span>{capitalize(fr.dashboard.deadlineName[d.code](periodName(d.period)))}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card home-next" aria-labelledby="home-next">
          <div className="card-head">
            <h2 id="home-next">{t.next}</h2>
          </div>
          <p className="home-note">
            {action ? (
              action.to ? (
                <Link to={action.to}>{action.text}</Link>
              ) : (
                action.text
              )
            ) : (
              t.nothing
            )}
          </p>
        </section>
      </div>
    </div>
  );
}

const capitalize = (s: string) => `${s[0]!.toUpperCase()}${s.slice(1)}`;
