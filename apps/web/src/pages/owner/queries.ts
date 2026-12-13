import type {
  DocumentView,
  MissingDocument,
  QuickEntryInput,
  YearEndForecastView,
} from '@compta/domain';
import { api } from '../../api/client';
import type { TeifPreview } from '../imports/queries';

export const documentsQueryKey = ['documents'] as const;
export const missingQueryKey = ['documents', 'missing'] as const;
export const forecastQueryKey = ['owner', 'forecast'] as const;

export const fetchDocuments = (status: 'inbox' | 'linked') =>
  api<DocumentView[]>(`/documents?status=${status}`);
export const fetchMissing = () => api<MissingDocument[]>('/documents/missing');
export const fetchDocumentTeif = (id: string) =>
  api<TeifPreview & { direction: 'sale' | 'purchase' }>(`/documents/${id}/teif`);

export function uploadDocument(file: File) {
  const body = new FormData();
  body.append('file', file, file.name);
  return api<DocumentView>('/documents', { method: 'POST', body });
}

export const confirmDocument = (
  id: string,
  body:
    | { kind: 'quick'; input: QuickEntryInput; post: boolean; remember?: boolean }
    | { kind: 'teif'; post: boolean },
) => api<DocumentView>(`/documents/${id}/confirm`, { method: 'POST', body });

export const linkDocument = (id: string, target: { entryId?: string; bankLineId?: string }) =>
  api<DocumentView>(`/documents/${id}/link`, { method: 'POST', body: target });

export const discardDocument = (id: string) =>
  api<DocumentView>(`/documents/${id}/discard`, { method: 'POST' });
export const restoreDocument = (id: string) =>
  api<DocumentView>(`/documents/${id}/restore`, { method: 'POST' });

export const documentFileUrl = (id: string) => `/api/documents/${id}/file`;

export const fetchForecast = (project: boolean) =>
  api<YearEndForecastView>(`/owner/forecast?project=${project}`);
export const savePreviousIs = (fiscalYearId: string, previousIs: string | null) =>
  api<{ id: string; previousIs: string | null }>(`/fiscal-years/${fiscalYearId}/previous-is`, {
    method: 'PUT',
    body: { previousIs },
  });
