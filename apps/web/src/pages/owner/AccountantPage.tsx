import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { fetchFiscalYears, fiscalYearsQueryKey } from '../fiscal/queries';
import { InviteCard } from '../members/MembersPage';
import { fetchMembers, membersKey } from '../members/queries';
import { fetchMissing, missingQueryKey } from './queries';

const t = fr.owner.accountant;
const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/** Downloads the zip, so a refusal (too large) can be shown instead of a broken file. */
async function downloadPack(year: number) {
  const res = await fetch(`/api/owner/pack?year=${year}`, { credentials: 'include' });
  if (!res.ok) {
    const problem = (await res.json().catch(() => ({}))) as { title?: string };
    throw new Error(problem.title ?? fr.errors.generic);
  }
  const name =
    /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ??
    `dossier_${year}.zip`;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Who() {
  const members = useQuery({ queryKey: membersKey, queryFn: fetchMembers });
  if (!members.data) return null;
  const accountants = members.data.members.filter((m) => m.role === 'accountant');
  const pending = members.data.invitations.filter((i) => i.role === 'accountant');
  if (accountants.length === 0 && pending.length === 0) {
    return (
      <div className="accountant-who">
        <p className="accountant-none">{t.none}</p>
        <InviteCard />
      </div>
    );
  }
  return (
    <section className="card" aria-labelledby="who-title">
      <div className="card-head">
        <h2 id="who-title">{t.whoTitle}</h2>
      </div>
      <ul className="accountant-list">
        {accountants.map((m) => (
          <li key={m.userId}>
            <span className="accountant-name">{m.fullName || m.email}</span>
            <span className="doc-row-meta">
              {m.email}, {t.since(longDate(m.joinedAt)).toLowerCase()}
            </span>
          </li>
        ))}
        {pending.map((i) => (
          <li key={i.id}>
            <span className="doc-row-meta">{t.pending(i.email)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Pack() {
  const toast = useToast();
  const years = useQuery({ queryKey: fiscalYearsQueryKey, queryFn: fetchFiscalYears });
  const missing = useQuery({ queryKey: missingQueryKey, queryFn: fetchMissing });
  const [chosen, setChosen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const list = [...(years.data ?? [])].sort((a, b) => b.year - a.year);
  const thisYear = new Date().getFullYear();
  const year = chosen ?? list.find((y) => y.year === thisYear)?.year ?? list[0]?.year ?? thisYear;
  const missingCount = missing.data?.length ?? 0;

  return (
    <section className="card pack-card" aria-labelledby="pack-title">
      <div className="card-head">
        <h2 id="pack-title">{t.packTitle}</h2>
        {list.length > 1 && (
          <select
            className="select"
            aria-label={t.year}
            value={year}
            onChange={(e) => setChosen(Number(e.target.value))}
          >
            {list.map((y) => (
              <option key={y.id} value={y.year}>
                {y.year}
              </option>
            ))}
          </select>
        )}
      </div>
      <p className="card-sub">{t.packText(year)}</p>
      {missing.data &&
        (missingCount > 0 ? (
          <p className="notice" role="note">
            <Icon name="alert" size={16} />
            <span>
              {t.missing(missingCount)}{' '}
              <Link to="/gerant/documents?vue=manquants">{t.seeMissing}</Link>
            </span>
          </p>
        ) : (
          <p className="pack-complete">
            <Icon name="check" size={16} />
            {t.complete}
          </p>
        ))}
      <button
        type="button"
        className="button-primary"
        disabled={busy || list.length === 0}
        onClick={() => {
          setBusy(true);
          downloadPack(year)
            .then(() => toast(t.downloaded))
            .catch((e: Error) => toast(e.message, 'error'))
            .finally(() => setBusy(false));
        }}
      >
        <Icon name="download" size={18} />
        {busy ? t.downloading : t.download(year)}
      </button>
    </section>
  );
}

/** Who the accountant is, and the year's file to hand over. */
export function AccountantPage() {
  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">{t.title}</h1>
        <p className="page-sub">{t.sub}</p>
      </header>
      <div className="accountant-grid">
        <Who />
        <Pack />
      </div>
    </div>
  );
}
