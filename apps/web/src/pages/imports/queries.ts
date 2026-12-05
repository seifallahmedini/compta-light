import type { QuickEntryInput, TeifInvoice } from '@compta/domain';
import { api } from '../../api/client';

export interface TeifPreview {
  importId: string;
  fileName: string;
  invoice: TeifInvoice;
  supplier: {
    id: string | null;
    name: string;
    matriculeFiscal: string;
    hasDefaultAccount: boolean;
  };
  input: QuickEntryInput;
  review: string[];
}

export interface ImportRow {
  id: string;
  originalName: string;
  partnerName: string | null;
  partnerMf: string | null;
  documentNumber: string | null;
  entryId: string | null;
  entryNumber: string | null;
  entryStatus: 'draft' | 'posted' | null;
  createdAt: string;
}

export const importsQueryKey = ['imports'] as const;
export const fetchImports = () => api<ImportRow[]>('/imports?kind=teif');

export function uploadTeif(file: File) {
  const body = new FormData();
  body.append('file', file, file.name);
  return api<TeifPreview>('/imports/teif', { method: 'POST', body });
}
export const confirmImport = (
  id: string,
  body: { accountId: string | null; rememberAccount: boolean; post: boolean },
) => api<{ entryId: string }>(`/imports/${id}/confirm`, { method: 'POST', body });
export const discardImport = (id: string) => api(`/imports/${id}`, { method: 'DELETE' });
