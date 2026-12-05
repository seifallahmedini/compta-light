import type { GeneralLedger, JournalListing, TrialBalance } from '@compta/domain';
import { api } from '../../api/client';
import type { Range } from './range';

const qs = (params: Record<string, string>) => new URLSearchParams(params).toString();

export const fetchTrialBalance = (r: Range) =>
  api<TrialBalance>(`/reports/trial-balance?${qs({ from: r.from, to: r.to })}`);
export const fetchGeneralLedger = (accountId: string, r: Range) =>
  api<GeneralLedger>(`/reports/general-ledger?${qs({ accountId, from: r.from, to: r.to })}`);
export const fetchJournalListing = (journalId: string, r: Range) =>
  api<JournalListing>(`/reports/journal?${qs({ journalId, from: r.from, to: r.to })}`);

/** Direct link to a file export; the browser downloads it with the session cookie. */
export const exportUrl = (report: string, params: Record<string, string>, format: 'csv' | 'pdf') =>
  `/api/reports/${report}?${qs({ ...params, format })}`;
