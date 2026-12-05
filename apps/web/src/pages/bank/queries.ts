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
  entryId: string | null;
  entryNumber: string | null;
  amountTnd: string | null;
  rate: string | null;
}

export interface OpenItem {
  lineId: string;
  entryId: string;
  entryNumber: string;
  date: string;
  label: string;
  partnerId: string | null;
  partnerName: string | null;
  kind: 'receivable' | 'payable';
  amount: string;
}
export interface Suggestions {
  line: BankLineRow & { currency: string; accountName: string; bankAccountId: string };
  rateHint: string | null;
  suggestions: { item: OpenItem; score: number; reasons: string[] }[];
  openItems: OpenItem[];
  transfers: {
    id: string;
    date: string;
    label: string;
    amount: string;
    accountName: string;
    currency: string;
  }[];
}

export const fetchSuggestions = (lineId: string) =>
  api<Suggestions>(`/bank-lines/${lineId}/suggestions`);
export const matchLine = (id: string, body: { itemLineIds: string[]; rate: string | null }) =>
  api<{ entryId: string; exchange: string }>(`/bank-lines/${id}/match`, { method: 'POST', body });
export const assignLine = (
  id: string,
  body: { accountId: string; label: string | null; vatCode: string | null; rate: string | null },
) => api<{ entryId: string }>(`/bank-lines/${id}/assign`, { method: 'POST', body });
export const transferLine = (id: string, body: { otherLineId: string; rate: string | null }) =>
  api<{ entryId: string }>(`/bank-lines/${id}/transfer`, { method: 'POST', body });
export const ignoreLine = (id: string) => api(`/bank-lines/${id}/ignore`, { method: 'POST' });
export const unmatchLine = (id: string) => api(`/bank-lines/${id}/unmatch`, { method: 'POST' });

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
