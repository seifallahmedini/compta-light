import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Account, SystemAccountRole } from '@compta/domain';
import { api } from '../../api/client';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { accountsQueryKey, fetchSystemAccounts, systemAccountsQueryKey } from './queries';

const ORDER: SystemAccountRole[] = [
  'CLIENTS',
  'SUPPLIERS',
  'DEFAULT_REVENUE',
  'DEFAULT_EXPENSE',
  'TVA_COLLECTED',
  'TVA_DEDUCTIBLE',
  'TVA_DEDUCTIBLE_FIXED_ASSETS',
  'TVA_CREDIT',
  'TVA_PAYABLE',
  'RS_PAYABLE',
  'RS_RECEIVABLE',
  'STAMP_DUTY_COLLECTED',
  'STAMP_DUTY_EXPENSE',
  'BANK_DEFAULT',
  'CASH',
  'ROUNDING',
];

export function SystemAccountsTab({ accounts }: { accounts: Account[] }) {
  const t = fr.chart;
  const queryClient = useQueryClient();
  const toast = useToast();
  const system = useQuery({ queryKey: systemAccountsQueryKey, queryFn: fetchSystemAccounts });
  const [saved, setSaved] = useState<SystemAccountRole | null>(null);
  const [error, setError] = useState<{ role: SystemAccountRole; message: string } | null>(null);
  const postable = accounts.filter((a) => a.isPostable && !a.isArchived);

  const save = useMutation({
    mutationFn: (body: { role: SystemAccountRole; accountId: string }) =>
      api('/settings/system-accounts', { method: 'PUT', body }),
    onMutate: () => {
      setSaved(null);
      setError(null);
    },
    onSuccess: async (_d, { role }) => {
      await queryClient.invalidateQueries({ queryKey: systemAccountsQueryKey });
      await queryClient.invalidateQueries({ queryKey: accountsQueryKey });
      setSaved(role);
      toast(t.savedRole(t.roles[role]!));
    },
    onError: (e, { role }) => setError({ role, message: e.message }),
  });

  const byRole = new Map(system.data?.map((s) => [s.role, s]));

  return (
    <>
      <p className="section-intro">{t.systemIntro}</p>
      <p className="note">
        <Icon name="alert" size={16} />
        {t.systemPending}
      </p>
      <div className="card table-card">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">{t.colUsage}</th>
              <th scope="col">{t.colAccount}</th>
              <th scope="col">
                <span className="visually-hidden">État</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {ORDER.map((role) => {
              const current = byRole.get(role);
              const selectId = `system-${role}`;
              return (
                <tr key={role}>
                  <td>
                    <label htmlFor={selectId}>{t.roles[role]}</label>
                  </td>
                  <td>
                    <select
                      id={selectId}
                      className="select num"
                      value={current?.accountId ?? ''}
                      disabled={!current || save.isPending}
                      onChange={(e) => save.mutate({ role, accountId: e.target.value })}
                    >
                      {postable.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} {a.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="row-status" aria-live="polite">
                    {saved === role && (
                      <span className="saved">
                        <Icon name="check" size={16} />
                        {t.saved}
                      </span>
                    )}
                    {error?.role === role && <span className="field-error">{error.message}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
