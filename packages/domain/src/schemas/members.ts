import { z } from 'zod';
import { EmailSchema, MemberRoleSchema } from './auth.js';

export const MemberSchema = z.object({
  userId: z.string(),
  email: z.string(),
  fullName: z.string().nullable(),
  role: MemberRoleSchema,
  joinedAt: z.string(),
});
export type Member = z.infer<typeof MemberSchema>;

export const InvitationSchema = z.object({
  id: z.string(),
  email: z.string(),
  role: MemberRoleSchema,
  createdAt: z.string(),
  expiresAt: z.string(),
});
export type Invitation = z.infer<typeof InvitationSchema>;

export const MembersSchema = z.object({
  members: z.array(MemberSchema),
  /** Pending invitations; empty for non-owners. */
  invitations: z.array(InvitationSchema),
});
export type Members = z.infer<typeof MembersSchema>;

export const InvitationInputSchema = z.object({
  email: EmailSchema,
  role: MemberRoleSchema.default('accountant'),
});
export type InvitationInput = z.infer<typeof InvitationInputSchema>;

/** Returned once, when the invitation is created: the link is not stored and can't be shown again. */
export const CreatedInvitationSchema = InvitationSchema.extend({ link: z.string() });
export type CreatedInvitation = z.infer<typeof CreatedInvitationSchema>;

/** What the invited person sees before accepting. */
export const InvitationPreviewSchema = z.object({
  companyName: z.string(),
  email: z.string(),
  role: MemberRoleSchema,
  invitedBy: z.string(),
  /** An account already exists for this email: accept with its password. */
  existingUser: z.boolean(),
});
export type InvitationPreview = z.infer<typeof InvitationPreviewSchema>;

export const AcceptInvitationSchema = z.object({
  fullName: z.string().trim().max(200).optional(),
  password: z.string().min(1).max(200),
});
export type AcceptInvitation = z.infer<typeof AcceptInvitationSchema>;

export const SwitchTenantSchema = z.object({ tenantId: z.string().uuid() });
