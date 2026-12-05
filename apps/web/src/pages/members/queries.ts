import type {
  CreatedInvitation,
  InvitationInput,
  InvitationPreview,
  Members,
} from '@compta/domain';
import { api } from '../../api/client';

export const membersKey = ['members'] as const;
export const fetchMembers = () => api<Members>('/members');
export const createInvitation = (body: InvitationInput) =>
  api<CreatedInvitation>('/invitations', { method: 'POST', body });
export const revokeInvitation = (id: string) =>
  api<void>(`/invitations/${id}`, { method: 'DELETE' });
export const removeMember = (userId: string) =>
  api<void>(`/members/${userId}`, { method: 'DELETE' });

export const fetchInvitation = (token: string) =>
  api<InvitationPreview>(`/invitations/${encodeURIComponent(token)}`);
export const acceptInvitation = (token: string, body: { password: string; fullName?: string }) =>
  api<{ tenantId: string }>(`/invitations/${encodeURIComponent(token)}/accept`, {
    method: 'POST',
    body,
  });
export const switchCompany = (tenantId: string) =>
  api<{ tenantId: string }>('/auth/switch', { method: 'POST', body: { tenantId } });
