import { useInfiniteQuery } from '@tanstack/react-query';
import { Loading } from '../../components/Loading';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AUDIT_FAMILIES, type AuditEvent, type AuditFamily, type AuditPage } from '@compta/domain';
import { api } from '../../api/client';
import { Icon } from '../../components/Icon';
import { fr } from '../../i18n/fr';
import { formatAmount, formatDate } from '../../lib/format';
import { initials } from '../../layout/UserMenu';
import { monthLabel } from '../tax/queries';

const t = fr.history;
const PAGE = 50;

const fetchHistory = (family: AuditFamily | null, before: string | null) => {
  const q = new URLSearchParams({ limit: String(PAGE) });
  if (family) q.set('family', family);
  if (before) q.set('before', before);
  return api<AuditPage>(`/audit-events?${q}`);
};

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' ? v : 0);

function dayLabel(iso: string, now = new Date()) {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return t.today;
  if (diff === 1) return t.yesterday;
  return d.toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** The object of the sentence (with a link when there is something to open) and a detail line. */
function describe(e: AuditEvent): { object: ReactNode; detail?: ReactNode } {
  const d = e.details;
  const entryLink = (id: unknown, label: string) =>
    typeof id === 'string' ? (
      <Link to={`/ecritures/${id}`} className="num">
        {label}
      </Link>
    ) : (
      <span className="num">{label}</span>
    );
  switch (e.action) {
    case 'entry.post': {
      const source = t.sources[str(d.source)];
      return {
        object: entryLink(e.targetId, str(d.number)),
        detail: [str(d.label), source].filter(Boolean).join(' · '),
      };
    }
    case 'entry.reverse':
      return {
        object: (
          <>
            {entryLink(d.reversedId, str(d.reversedNumber))} {t.reversedBy('')}
            {entryLink(e.targetId, str(d.number))}
          </>
        ),
        detail: str(d.label),
      };
    case 'entry.delete':
      return {
        object: <>du {formatDate(str(d.date))}</>,
        detail: str(d.label),
      };
    case 'import.confirm':
      return d.kind === 'bank'
        ? { object: t.bankStatement(str(d.bankAccount), num(d.added)), detail: str(d.file) }
        : {
            object: (
              <>
                {t.invoiceFrom(str(d.documentNumber), str(d.supplier))}
                {typeof d.entryId === 'string' && (
                  <>
                    {' '}
                    <Link to={`/ecritures/${d.entryId}`}>{t.open}</Link>
                  </>
                )}
              </>
            ),
            detail: [str(d.file), d.posted ? '' : t.asDraft].filter(Boolean).join(' · '),
          };
    case 'import.discard':
      return { object: <span className="history-file">{str(d.file)}</span> };
    case 'period.lock':
    case 'period.unlock': {
      const month = str(d.month);
      const declared = (e.action === 'period.lock' ? d : d.declared) as Record<
        string,
        unknown
      > | null;
      return {
        object: <Link to={`/declaration?mois=${month}`}>{monthLabel(month)}</Link>,
        detail:
          e.action === 'period.unlock'
            ? t.reason(str(d.reason))
            : declared &&
              t.lockFigures(
                formatAmount(str(declared.tvaDue) || '0'),
                formatAmount(str(declared.tvaCredit) || '0'),
                formatAmount(str(declared.withheld) || '0'),
              ),
      };
    }
    case 'invitation.create':
      return {
        object: str(d.email),
        detail: t.asRole(fr.dashboard.roles[d.role as 'owner' | 'accountant'] ?? ''),
      };
    case 'invitation.revoke':
      return { object: str(d.email) };
    case 'member.join':
      return {
        object: '',
        detail: t.asRole(fr.dashboard.roles[d.role as 'owner' | 'accountant'] ?? ''),
      };
    case 'member.remove':
      return { object: str(d.name) || str(d.email) };
    case 'firm.client_created':
    case 'firm.client_ended':
      return { object: str(d.firmName) };
    case 'firm.access_granted':
    case 'firm.access_revoked':
      return { object: str(d.name) || str(d.email) };
    case 'document.uploaded':
    case 'document.linked':
    case 'document.discarded':
    case 'document.deleted':
      return { object: str(d.name) };
    case 'certificate.confirmed':
      return { object: str(d.payer), detail: formatAmount(str(d.amount)) };
    case 'certificate.removed':
      return { object: str(d.name) };
    case 'pack.downloaded':
      return { object: String(d.year ?? '') };
    case 'fiscal_year.previous_is_set':
      return {
        object: String(d.year ?? ''),
        detail: d.previousIs ? formatAmount(str(d.previousIs)) : t.cleared,
      };
    default:
      return { object: '' };
  }
}

const FAMILY_OF: Record<string, AuditFamily> = {
  entry: 'entry',
  import: 'import',
  period: 'period',
  member: 'member',
  invitation: 'member',
  firm: 'member',
  fiscal_year: 'period',
  document: 'import',
  pack: 'import',
  ai: 'member',
};

function Event({ e }: { e: AuditEvent }) {
  const { object, detail } = describe(e);
  const family = FAMILY_OF[e.action.split('.')[0]!] ?? 'entry';
  return (
    <li className="history-event" data-family={family} data-action={e.action}>
      <time className="history-time num" dateTime={e.at}>
        {time(e.at)}
      </time>
      <span className="history-dot" aria-hidden="true" />
      <div className="history-body">
        <p className="history-line">
          {e.actor ? (
            <span className="history-actor">
              <span className="avatar avatar-xs" aria-hidden="true">
                {initials({ fullName: e.actor.name, email: e.actor.email })}
              </span>
              {e.actor.name}
            </span>
          ) : (
            <span className="history-actor">{t.someone}</span>
          )}{' '}
          {t.actions[e.action] ?? e.action} {object}
        </p>
        {detail && <p className="history-detail">{detail}</p>}
      </div>
    </li>
  );
}

export function HistoryPage() {
  const [search, setSearch] = useSearchParams();
  const raw = search.get('type');
  const family = (AUDIT_FAMILIES as readonly string[]).includes(raw ?? '')
    ? (raw as AuditFamily)
    : null;
  const q = useInfiniteQuery({
    queryKey: ['audit-events', family],
    queryFn: ({ pageParam }) => fetchHistory(family, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const events = q.data?.pages.flatMap((p) => p.events) ?? [];
  const days: [string, AuditEvent[]][] = [];
  for (const e of events) {
    const label = dayLabel(e.at);
    const last = days.at(-1);
    if (last && last[0] === label) last[1].push(e);
    else days.push([label, [e]]);
  }

  return (
    <div className="page history-page">
      <header className="page-head">
        <h1 className="page-title">{t.title}</h1>
        <p className="page-sub">{t.sub}</p>
      </header>

      <div className="chips history-filters" role="group" aria-label={t.filters}>
        {([null, ...AUDIT_FAMILIES] as (AuditFamily | null)[]).map((f) => (
          <button
            key={f ?? 'all'}
            type="button"
            className="chip"
            aria-pressed={family === f}
            onClick={() => setSearch(f ? { type: f } : {}, { replace: true })}
          >
            {f ? t.families[f] : t.all}
          </button>
        ))}
      </div>

      {q.isPending || q.isError ? (
        <Loading query={q} />
      ) : events.length === 0 ? (
        <div className="card empty-state">
          <Icon name="history" size={22} />
          <p>{family ? t.emptyFiltered : t.empty}</p>
        </div>
      ) : (
        <div className="history">
          {days.map(([label, list]) => (
            <section key={label} className="history-day" aria-label={label}>
              <h2 className="history-day-label">{label}</h2>
              <ol className="history-list" role="list">
                {list.map((e) => (
                  <Event key={e.id} e={e} />
                ))}
              </ol>
            </section>
          ))}
          <div className="history-foot">
            {q.hasNextPage ? (
              <button
                type="button"
                className="button-secondary"
                disabled={q.isFetchingNextPage}
                onClick={() => void q.fetchNextPage()}
              >
                {q.isFetchingNextPage ? t.loadingMore : t.more}
              </button>
            ) : (
              <p className="history-end">{t.end}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
