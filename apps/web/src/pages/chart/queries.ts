import type { Account, SystemAccount } from '@compta/domain';
import { api } from '../../api/client';

export const accountsQueryKey = ['accounts'] as const;
export const systemAccountsQueryKey = ['system-accounts'] as const;

export const fetchAccounts = () => api<Account[]>('/accounts');
export const fetchSystemAccounts = () => api<SystemAccount[]>('/settings/system-accounts');

/** Lower-case, accent-free text for search. */
export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
