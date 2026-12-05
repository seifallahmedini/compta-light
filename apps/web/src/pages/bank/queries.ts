import { api } from '../../api/client';

export interface StatementLine {
  date: string;
  valueDate: string | null;
  label: string;
  reference: string | null;
  amount: string;
  alreadyImported: boolean;
}
export interface BankPreview {
  importId: string;
  fileName: string;
  statement: {
    bank: string;
    accountNumber: string | null;
    iban: string | null;
    currency: string;
    periodFrom: string | null;
    periodTo: string | null;
    holder: string | null;
    openingBalance: string;
    closingBalance: string;
  };
  bankAccount: { id: string; name: string; accountId: string; currency: string } | null;
  suggestedName: string;
  lines: StatementLine[];
  newLines: number;
  previousClosing: string | null;
  review: string[];
}
export interface BankAccountRow {
  id: string;
  name: string;
  bank: string;
  iban: string | null;
  currency: string;
  accountCode: string;
  accountLabel: string;
  lines: number;
  unmatched: number;
  statementBalance: string | null;
  statementDate: string | null;
}
export interface BankLineRow {
  id: string;
  date: string;
  valueDate: string | null;
  label: string;
  reference: string | null;
  amount: string;
  status: 'unmatched' | 'matched' | 'ignored';
}

export const bankAccountsQueryKey = ['bank-accounts'] as const;
export const fetchBankAccounts = () => api<BankAccountRow[]>('/bank-accounts');
export const fetchBankLines = (id: string) => api<BankLineRow[]>(`/bank-accounts/${id}/lines`);
export function uploadStatement(file: File) {
  const body = new FormData();
  body.append('file', file, file.name);
  return api<BankPreview>('/imports/bank', { method: 'POST', body });
}
export const confirmStatement = (
  id: string,
  body: { accountId: string | null; name: string | null },
) =>
  api<{ bankAccountId: string; added: number; skipped: number }>(`/imports/${id}/confirm-bank`, {
    method: 'POST',
    body,
  });
export const discardStatement = (id: string) => api(`/imports/${id}`, { method: 'DELETE' });
