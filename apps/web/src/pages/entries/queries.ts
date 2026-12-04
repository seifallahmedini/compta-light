import type { Entry, EntryInput, EntrySummary, Journal } from '@compta/domain';
import { api } from '../../api/client';

export const journalsQueryKey = ['journals'] as const;
export const entriesQueryKey = ['entries'] as const;
export const entryQueryKey = (id: string) => ['entries', id] as const;

export const fetchJournals = () => api<Journal[]>('/journals');
export const fetchEntries = (params: Record<string, string | undefined>) => {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]);
  const s = qs.toString();
  return api<EntrySummary[]>(`/entries${s ? `?${s}` : ''}`);
};
export const fetchEntry = (id: string) => api<Entry>(`/entries/${id}`);

export const createEntry = (body: EntryInput) => api<Entry>('/entries', { method: 'POST', body });
export const updateEntry = (id: string, body: EntryInput) =>
  api<Entry>(`/entries/${id}`, { method: 'PUT', body });
export const postEntryRequest = (id: string) =>
  api<Entry>(`/entries/${id}/post`, { method: 'POST' });
export const deleteEntry = (id: string) => api(`/entries/${id}`, { method: 'DELETE' });
export const reverseEntry = (id: string, date: string) =>
  api<Entry>(`/entries/${id}/reverse`, { method: 'POST', body: { date } });
