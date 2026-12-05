import { useQuery } from '@tanstack/react-query';
import { Loading } from '../../components/Loading';
import { useSearchParams } from 'react-router';
import { fr } from '../../i18n/fr';
import { AccountsTab } from './AccountsTab';
import { accountsQueryKey, fetchAccounts } from './queries';
import { SystemAccountsTab } from './SystemAccountsTab';

type Tab = 'accounts' | 'system';

export function ChartOfAccounts() {
  const t = fr.chart;
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('onglet') === 'application' ? 'system' : 'accounts';
  const setTab = (next: Tab) => setParams(next === 'system' ? { onglet: 'application' } : {});
  const focusCode = params.get('compte');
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
        {accounts.isPending || accounts.isError ? (
          <Loading query={accounts} />
        ) : tab === 'accounts' ? (
          <AccountsTab accounts={list} focusCode={focusCode} />
        ) : (
          <SystemAccountsTab accounts={list} />
        )}
      </div>
    </div>
  );
}
