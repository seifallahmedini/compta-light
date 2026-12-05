import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import type { Firm, PortfolioRow } from '@compta/domain';
import { api } from '../../api/client';
import { meQueryKey } from '../../auth/useMe';
import { switchCompany } from '../members/queries';

export const firmQueryKey = ['firm'] as const;
export const portfolioQueryKey = ['firm', 'portfolio'] as const;
export const fetchFirm = () => api<Firm>('/firm');
export const fetchPortfolio = () => api<PortfolioRow[]>('/firm/portfolio');

/** Opens a client file: a new session on that company, then `path` with nothing cached. */
export function useOpenClient() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ tenantId }: { tenantId: string; path?: string }) => switchCompany(tenantId),
    onSuccess: async (_data, { path }) => {
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== meQueryKey[0] });
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      navigate(path ?? '/', { replace: true });
    },
  });
}

export const createFirmInvitation = (email: string) =>
  api<{ id: string; email: string; createdAt: string; expiresAt: string; link: string }>(
    '/firm/invitations',
    { method: 'POST', body: { email } },
  );
export const revokeFirmInvitation = (id: string) =>
  api(`/firm/invitations/${id}`, { method: 'DELETE' });
export const removeFirmMember = (userId: string) =>
  api(`/firm/members/${userId}`, { method: 'DELETE' });
export const setAssignees = (tenantId: string, userIds: string[]) =>
  api(`/firm/clients/${tenantId}/assignees`, { method: 'PUT', body: { userIds } });
export const fetchFirmInvitation = (token: string) =>
  api<{ firmName: string; email: string; invitedBy: string; existingUser: boolean }>(
    `/firm-invitations/${encodeURIComponent(token)}`,
  );
export const acceptFirmInvitation = (
  token: string,
  body: { password: string; fullName?: string },
) =>
  api<{ userId: string; tenantId: string | null }>(
    `/firm-invitations/${encodeURIComponent(token)}/accept`,
    { method: 'POST', body },
  );
