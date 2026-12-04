import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type { Account } from '@compta/domain';
import { api } from '../../api/client';
import { Icon } from '../../components/Icon';
import { fr } from '../../i18n/fr';
import { AddAccountDialog } from './AddAccountDialog';
import { accountsQueryKey, normalize } from './queries';

const CLASSES = ['1', '2', '3', '4', '5', '6', '7'];

export function AccountsTab({ accounts }: { accounts: Account[] }) {
  const t = fr.chart;
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [cls, setCls] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState<Account | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const visible = useMemo(() => {
    const q = normalize(query.trim());
    return accounts.filter(
      (a) =>
        (showArchived || !a.isArchived) &&
        (!cls || a.code.startsWith(cls)) &&
        (!q || a.code.startsWith(q) || normalize(a.label).includes(q)),
    );
  }, [accounts, query, cls, showArchived]);

  const archive = useMutation({
    mutationFn: ({ account, archived }: { account: Account; archived: boolean }) =>
      api(`/accounts/${account.id}`, { method: 'PATCH', body: { archived } }),
    onSuccess: async (_d, { account, archived }) => {
      await queryClient.invalidateQueries({ queryKey: accountsQueryKey });
      setNotice(archived ? t.archivedDone(account.code) : t.restoredDone(account.code));
    },
    onError: (error) => setNotice(error.message),
  });

  return (
    <>
      <div className="toolbar">
        <label className="search">
          <Icon name="search" size={18} />
          <span className="visually-hidden">{t.search}</span>
          <input
            type="search"
            placeholder={t.search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="chips" role="group" aria-label={t.classFilter}>
          <button type="button" aria-pressed={cls === null} onClick={() => setCls(null)}>
            {t.allClasses}
          </button>
          {CLASSES.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={cls === c}
              title={t.classes[c]}
              aria-label={`${t.classFilter} ${c}, ${t.classes[c]}`}
              onClick={() => setCls(cls === c ? null : c)}
            >
              {c}
            </button>
          ))}
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          {t.showArchived}
        </label>
      </div>

      <p className="table-meta" aria-live="polite">
        {notice ??
          t.count(visible.length, accounts.filter((a) => showArchived || !a.isArchived).length)}
      </p>

      <div className="card table-card">
        <table className="data-table accounts-table">
          <thead>
            <tr>
              <th scope="col">{t.colCode}</th>
              <th scope="col">{t.colLabel}</th>
              <th scope="col">{t.colType}</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((a) => (
              <tr
                key={a.id}
                data-heading={!a.isPostable || undefined}
                data-archived={a.isArchived || undefined}
              >
                <td
                  className="num account-code"
                  style={{ paddingLeft: `${0.75 + (a.code.length - 2) * 0.75}rem` }}
                >
                  {a.code}
                </td>
                <td className="account-label">{a.label}</td>
                <td>
                  <span className="tags">
                    {a.isArchived ? (
                      <span className="tag">{t.archived}</span>
                    ) : a.isPostable ? (
                      <span className="tag tag-quiet">{t.postable}</span>
                    ) : (
                      <span className="tag tag-quiet">{t.heading}</span>
                    )}
                    {a.role && (
                      <span className="tag tag-primary" title={t.usedBy}>
                        {t.roles[a.role]}
                      </span>
                    )}
                  </span>
                </td>
                <td className="row-actions">
                  <span role="group" aria-label={t.actions(a.code)}>
                    {!a.isArchived && (
                      <button
                        type="button"
                        className="icon-button"
                        title={t.addChild}
                        aria-label={`${t.addChild} (${a.code})`}
                        onClick={() => {
                          setNotice(null);
                          setAdding(a);
                        }}
                      >
                        <Icon name="plus" size={16} />
                      </button>
                    )}
                    {!a.role && (
                      <button
                        type="button"
                        className="icon-button"
                        title={a.isArchived ? t.restore : t.archive}
                        aria-label={`${a.isArchived ? t.restore : t.archive} (${a.code})`}
                        onClick={() => archive.mutate({ account: a, archived: !a.isArchived })}
                      >
                        <Icon name={a.isArchived ? 'restore' : 'archive'} size={16} />
                      </button>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 && <p className="table-empty">{t.empty}</p>}
      </div>

      {adding && (
        <AddAccountDialog
          parent={adding}
          onClose={() => setAdding(null)}
          onCreated={(account) => {
            setAdding(null);
            setNotice(t.created(account.code, account.role ? t.roles[account.role] : undefined));
          }}
        />
      )}
    </>
  );
}
