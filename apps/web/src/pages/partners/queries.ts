import type { Partner, PartnerInput } from '@compta/domain';
import { api } from '../../api/client';

export const partnersQueryKey = ['partners'] as const;
export const fetchPartners = (params: { q?: string; kind?: string } = {}) => {
  const qs = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v) as [string, string][],
  ).toString();
  return api<Partner[]>(`/partners${qs ? `?${qs}` : ''}`);
};
export const createPartner = (body: PartnerInput) =>
  api<Partner>('/partners', { method: 'POST', body });
export const updatePartner = (id: string, body: PartnerInput) =>
  api<Partner>(`/partners/${id}`, { method: 'PUT', body });
