import { buildTodo, upcomingDeadlines, type Dashboard, type TodoItem } from '@compta/domain';
import { Link } from 'react-router';
import { Icon } from '../../components/Icon';
import { fr } from '../../i18n/fr';
import { dayMonth, periodName } from './queries';

const t = fr.dashboard.todo;

/** Sentence, detail line and destination of a to-do item. */
function describe(item: TodoItem, today: string): { text: string; hint: string; to: string } {
  switch (item.code) {
    case 'NO_FISCAL_YEAR':
      return {
        text: t.noFiscalYear(today.slice(0, 4)),
        hint: t.noFiscalYearHint,
        to: '/exercices?ouvrir=1',
      };
    case 'DECLARATION_BLOCKED': {
      const month = periodName(item.month);
      const parts = [
        item.draftCount ? t.blockedDrafts(item.draftCount, month) : null,
        item.earlierOpenMonths.length
          ? t.blockedEarlier(item.earlierOpenMonths.map((m) => periodName(m, true)).join(', '))
          : null,
      ].filter(Boolean);
      return {
        text: t.blocked(month),
        hint: parts.join(' ; '),
        to: `/declaration?mois=${item.month}`,
      };
    }
    case 'DECLARATION_WARNINGS':
      return {
        text: t.warnings(item.count, periodName(item.month)),
        hint: t.warningsHint,
        to: `/declaration?mois=${item.month}`,
      };
    case 'TEIF_PENDING':
      return { text: t.teif(item.count), hint: t.teifHint, to: '/ecritures/import' };
    case 'BANK_UNMATCHED':
      return {
        text: t.bank(item.count),
        hint: item.bankLabel,
        to: `/banque?compte=${item.bankAccountId}`,
      };
    case 'DRAFTS':
      return { text: t.drafts(item.count), hint: t.draftsHint, to: '/ecritures?statut=brouillon' };
    case 'MISSING_DOCUMENTS':
      return {
        text: t.missingDocuments(item.count),
        hint: t.missingDocumentsHint,
        to: '/gerant/documents?vue=manquants',
      };
    case 'DECLARATION_READY':
      return {
        text: t.ready(periodName(item.month)),
        hint: t.readyHint(item.daysLeft),
        to: `/declaration?mois=${item.month}`,
      };
  }
}

/** What is left to do, most pressing first; each row opens the screen that clears it. */
export function TodoCard({ dashboard }: { dashboard: Dashboard }) {
  const items = buildTodo(dashboard);
  const next = upcomingDeadlines(dashboard.today, undefined, 1)[0];
  return (
    <section className="card todo" aria-labelledby="todo-title">
      <div className="card-head">
        <h2 id="todo-title">{t.title}</h2>
        {items.length > 0 && <span className="badge">{items.length}</span>}
      </div>
      {items.length === 0 ? (
        <div className="todo-empty">
          <span className="todo-empty-mark" aria-hidden="true">
            <Icon name="check" size={18} />
          </span>
          <div>
            <p className="todo-empty-title">{t.empty}</p>
            <p className="todo-empty-text">
              {t.emptyHint}{' '}
              {next &&
                t.nextDeadline(
                  fr.dashboard.deadlineName[next.code](periodName(next.period)),
                  dayMonth(next.dueDate),
                )}
            </p>
          </div>
        </div>
      ) : (
        <ul className="todo-list" aria-labelledby="todo-title">
          {items.map((item, i) => {
            const { text, hint, to } = describe(item, dashboard.today);
            return (
              <li key={`${item.code}-${i}`} className="todo-item" data-tone={item.tone}>
                <Link to={to} className="todo-link">
                  <span className="visually-hidden">{t.tones[item.tone]} : </span>
                  <span className="todo-body">
                    <span className="todo-text">{text}</span>
                    {hint && <span className="todo-hint">{hint}</span>}
                  </span>
                  <Icon name="chevronRight" size={16} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
