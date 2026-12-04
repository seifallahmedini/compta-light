import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Account } from '@compta/domain';
import { api } from '../../api/client';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { AddAccountDialog } from './AddAccountDialog';
import { accountsQueryKey } from './queries';
import { defaultExpanded, pathTo, visibleRows } from './tree';

const CLASSES = ['1', '2', '3', '4', '5', '6', '7'];

export function AccountsTab({
  accounts,
  focusCode,
}: {
  accounts: Account[];
  focusCode?: string | null;
}) {
  const t = fr.chart;
  const toast = useToast();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [cls, setCls] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [expanded, setExpanded] = useState(() => defaultExpanded(accounts));
  const [adding, setAdding] = useState<Account | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);

  // Arriving from the command bar with ?compte=CODE: open its branch and bring it into view.
  useEffect(() => {
    if (!focusCode) return;
    setQuery('');
    setCls(null);
    setExpanded((prev) => new Set([...prev, ...pathTo(accounts, focusCode)]));
    setHighlight(focusCode);
  }, [focusCode, accounts]);
  useEffect(() => {
    if (!highlight) return;
    tableRef.current
      ?.querySelector(`[data-code="${highlight}"]`)
      ?.scrollIntoView?.({ block: 'center' });
  }, [highlight, expanded]);

  const rows = useMemo(
    () => visibleRows(accounts, { query, cls, showArchived, expanded }),
    [accounts, query, cls, showArchived, expanded],
  );
  const searching = query.trim() !== '';
  const total = accounts.filter((a) => showArchived || !a.isArchived).length;

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const archive = useMutation({
    mutationFn: ({ account, archived }: { account: Account; archived: boolean }) =>
      api(`/accounts/${account.id}`, { method: 'PATCH', body: { archived } }),
    onSuccess: async (_d, { account, archived }) => {
      await queryClient.invalidateQueries({ queryKey: accountsQueryKey });
      toast(archived ? t.archivedDone(account.code) : t.restoredDone(account.code));
    },
    onError: (error) => toast(error.message, 'error'),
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
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlight(null);
            }}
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

      <div className="table-bar">
        <p className="table-meta" aria-live="polite">
          {searching ? t.count(rows.length, total) : t.countTree(rows.length, total)}
        </p>
        {!searching && (
          <span className="table-bar-actions">
            <button
              type="button"
              className="link-button"
              onClick={() => setExpanded(new Set(accounts.map((a) => a.id)))}
            >
              {t.expandAll}
            </button>
            <button type="button" className="link-button" onClick={() => setExpanded(new Set())}>
              {t.collapseAll}
            </button>
          </span>
        )}
      </div>

      <div className="card table-card">
        <table ref={tableRef} className="data-table accounts-table">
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
            {rows.map(({ account: a, depth, hasChildren }) => {
              const isOpen = searching || expanded.has(a.id);
              return (
                <tr
                  key={a.id}
                  data-code={a.code}
                  data-depth={depth}
                  data-heading={!a.isPostable || undefined}
                  data-archived={a.isArchived || undefined}
                  data-highlight={highlight === a.code || undefined}
                >
                  <td className="account-code">
                    <span className="tree-cell" style={{ paddingLeft: `${depth * 1.1}rem` }}>
                      {hasChildren ? (
                        <button
                          type="button"
                          className="tree-toggle"
                          aria-expanded={isOpen}
                          aria-label={`${isOpen ? t.collapse : t.expand} ${a.code}`}
                          disabled={searching}
                          onClick={() => toggle(a.id)}
                        >
                          <Icon name="chevronRight" size={14} />
                        </button>
                      ) : (
                        <span className="tree-spacer" aria-hidden="true" />
                      )}
                      <span className="num">{a.code}</span>
                    </span>
                  </td>
                  <td className="account-label">{a.label}</td>
                  <td>
                    <span className="tags">
                      {a.isArchived ? (
                        <span className="tag">{t.archived}</span>
                      ) : a.isPostable ? (
                        <span className="tag tag-quiet">{t.postable}</span>
                      ) : null}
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
                          onClick={() => setAdding(a)}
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
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="table-empty">{t.empty}</p>}
      </div>

      {adding && (
        <AddAccountDialog
          parent={adding}
          onClose={() => setAdding(null)}
          onCreated={(account) => {
            setAdding(null);
            setExpanded((prev) => new Set([...prev, adding.id]));
            setHighlight(account.code);
            toast(t.created(account.code, account.role ? t.roles[account.role] : undefined));
          }}
        />
      )}
    </>
  );
}
