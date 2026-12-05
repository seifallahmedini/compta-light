import { useQuery } from '@tanstack/react-query';
import { Loading } from '../../components/Loading';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatMf, TAX_RATES, type Partner } from '@compta/domain';
import { Icon } from '../../components/Icon';
import { fr } from '../../i18n/fr';
import { PartnerDialog } from './PartnerDialog';
import { fetchPartners, partnersQueryKey } from './queries';

type KindFilter = 'all' | 'client' | 'supplier';
const rsLabel = (code: string | null) => {
  const rate = TAX_RATES.find((r) => r.code === code);
  return rate ? `${(rate.rateBp / 100).toLocaleString('fr-FR')} %` : '';
};

export function PartnersPage() {
  const t = fr.partners;
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');
  const [editing, setEditing] = useState<Partner | null>(null);
  const creating = params.get('nouveau') === '1';
  const setCreating = (open: boolean) =>
    setParams(
      (p) => {
        if (open) p.set('nouveau', '1');
        else p.delete('nouveau');
        return p;
      },
      { replace: true },
    );

  const query = { q: q.trim() || undefined, kind: kind === 'all' ? undefined : kind };
  const partners = useQuery({
    queryKey: [...partnersQueryKey, query],
    queryFn: () => fetchPartners(query),
    placeholderData: (prev) => prev,
  });
  const list = partners.data ?? [];
  const filtered = Boolean(query.q || query.kind);

  const newButton = (
    <button type="button" className="button-primary" onClick={() => setCreating(true)}>
      <Icon name="plus" size={18} />
      {t.new}
    </button>
  );

  return (
    <div className="page">
      <header className="page-head page-head-actions">
        <div>
          <h1 className="page-title">{t.title}</h1>
          <p className="page-sub">{t.sub}</p>
        </div>
        {newButton}
      </header>

      <div className="toolbar">
        <label className="search">
          <Icon name="search" size={18} />
          <span className="visually-hidden">{t.search}</span>
          <input
            type="search"
            placeholder={t.search}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <div className="chips" role="group" aria-label={t.kindFilter}>
          {(
            [
              ['all', t.all],
              ['client', t.clients],
              ['supplier', t.suppliers],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={kind === value}
              onClick={() => setKind(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {partners.isPending || partners.isError ? (
        <Loading query={partners} />
      ) : list.length === 0 && !filtered ? (
        <section className="card empty-state">
          <span className="empty-icon" aria-hidden="true">
            <Icon name="users" size={22} />
          </span>
          <h2>{t.emptyTitle}</h2>
          <p>{t.emptyText}</p>
          {newButton}
        </section>
      ) : (
        <>
          <p className="table-meta" aria-live="polite">
            {t.count(list.length)}
          </p>
          <div className="card table-card">
            <table className="data-table partners-table">
              <thead>
                <tr>
                  <th scope="col">{t.colName}</th>
                  <th scope="col">{t.colKind}</th>
                  <th scope="col">{t.colMf}</th>
                  <th scope="col">{t.colRs}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.id} className="row-link" onClick={() => setEditing(p)}>
                    <td>
                      <button
                        type="button"
                        className="link-button row-title"
                        onClick={(e) => (e.stopPropagation(), setEditing(p))}
                      >
                        {p.name}
                      </button>
                      {p.address && <span className="row-sub">{p.address}</span>}
                    </td>
                    <td>
                      <span className="tag tag-quiet">{t.kinds[p.kind]}</span>
                    </td>
                    <td className="num">
                      {p.matriculeFiscal ? (
                        formatMf(p.matriculeFiscal)
                      ) : (
                        <span className="muted">{t.noMf}</span>
                      )}
                    </td>
                    <td className="num">{rsLabel(p.rsCode)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length === 0 && <p className="table-empty">{t.emptyFiltered}</p>}
          </div>
        </>
      )}

      {creating && (
        <PartnerDialog
          defaultKind={kind === 'supplier' ? 'supplier' : 'client'}
          onClose={() => setCreating(false)}
        />
      )}
      {editing && <PartnerDialog partner={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
