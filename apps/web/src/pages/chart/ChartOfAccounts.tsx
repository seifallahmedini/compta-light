import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { fr } from '../../i18n/fr';
import { AccountsTab } from './AccountsTab';
import { accountsQueryKey, fetchAccounts } from './queries';
import { SystemAccountsTab } from './SystemAccountsTab';

type Tab = 'accounts' | 'system';

export function ChartOfAccounts() {
  const t = fr.chart;
  const [tab, setTab] = useState<Tab>('accounts');
  const accounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts });
  const list = accounts.data ?? [];

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">{t.title}</h1>
        {accounts.data && <p className="page-sub">{t.sub(list.length)}</p>}
      </header>

      <div className="tabs" role="tablist" aria-label={t.title}>
        {(
          [
            ['accounts', t.tabAccounts],
            ['system', t.tabSystem],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="tab-panel">
        {accounts.isPending ? (
          <p className="loading" aria-busy="true" />
        ) : tab === 'accounts' ? (
          <AccountsTab accounts={list} />
        ) : (
          <SystemAccountsTab accounts={list} />
        )}
      </div>
    </div>
  );
}
