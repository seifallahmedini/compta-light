import type {
  AiSettings,
  DocumentView,
  MissingDocument,
  CertificateProposal,
  ConfirmCertificateInput,
  MonthDetail,
  MonthList,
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
/** Deletes a document and what was read from it, for good (its month must be open). */
export const deleteDocument = (id: string) => api<void>(`/documents/${id}`, { method: 'DELETE' });

export const aiSettingsQueryKey = ['owner', 'ai-settings'] as const;
export const fetchAiSettings = () => api<AiSettings>('/owner/ai-settings');
export const saveAiSettings = (enabled: boolean) =>
  api<AiSettings>('/owner/ai-settings', { method: 'PUT', body: { enabled } });

/** Asks the AI model to read a receipt; the document comes back with its new proposal. */
export const readDocument = (id: string) =>
  api<{
    document: DocumentView;
    reading: { outcome: 'ok' | 'checks_failed' | 'error' | 'timeout' };
  }>(`/documents/${id}/read`, { method: 'POST' });

export const documentFileUrl = (id: string) => `/api/documents/${id}/file`;

export const fetchForecast = (project: boolean) =>
  api<YearEndForecastView>(`/owner/forecast?project=${project}`);
export const savePreviousIs = (fiscalYearId: string, previousIs: string | null) =>
  api<{ id: string; previousIs: string | null }>(`/fiscal-years/${fiscalYearId}/previous-is`, {
    method: 'PUT',
    body: { previousIs },
  });

export const monthsQueryKey = ['owner', 'months'] as const;
export const fetchMonths = () => api<MonthList>('/owner/months');
export const fetchMonth = (month: string) => api<MonthDetail>(`/owner/months/${month}`);

/** A certificate or a bank statement for a month: kept as proof, never booked. */
export function uploadProof(file: File, kind: 'rs_certificate' | 'bank_statement', month: string) {
  const body = new FormData();
  body.append('file', file, file.name);
  return api<DocumentView>(`/documents?kind=${kind}&month=${month}`, { method: 'POST', body });
}
export const saveRemoteDeclaration = (remoteDeclaration: boolean) =>
  api<{ remoteDeclaration: boolean }>('/owner/settings/remote-declaration', {
    method: 'PATCH',
    body: { remoteDeclaration },
  });

export const fetchCertificateProposal = (id: string) =>
  api<CertificateProposal>(`/documents/${id}/certificate-proposal`);
export const confirmCertificate = (id: string, body: ConfirmCertificateInput) =>
  api<unknown>(`/documents/${id}/confirm-certificate`, { method: 'POST', body });
export const closeMonth = (month: string, acceptGaps: boolean) =>
  api<unknown>(`/owner/months/${month}/close`, { method: 'POST', body: { acceptGaps } });
