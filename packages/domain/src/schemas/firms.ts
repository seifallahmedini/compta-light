import { z } from 'zod';
import { normalizeMf } from '../matriculeFiscal.js';
import { EmailSchema } from './auth.js';

export const FirmRoleSchema = z.enum(['admin', 'collaborator']);
export type FirmRole = z.infer<typeof FirmRoleSchema>;

export const CreateFirmInputSchema = z.object({
  name: z.string().trim().min(2, { message: 'Nom du cabinet requis' }).max(200),
});
export type CreateFirmInput = z.infer<typeof CreateFirmInputSchema>;

export const FirmMemberSchema = z.object({
  userId: z.string(),
  email: z.string(),
  fullName: z.string().nullable(),
  role: FirmRoleSchema,
  joinedAt: z.string(),
});
export type FirmMember = z.infer<typeof FirmMemberSchema>;

export const FirmClientSchema = z.object({
  tenantId: z.string(),
  name: z.string(),
  matriculeFiscal: z.string(),
  /** Collaborators (not admins) who work on this client. */
  assignees: z.array(z.string()),
  createdAt: z.string(),
});
export type FirmClient = z.infer<typeof FirmClientSchema>;

export const FirmInvitationSchema = z.object({
  id: z.string(),
  email: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
});
export type FirmInvitation = z.infer<typeof FirmInvitationSchema>;

export const FirmSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The signed-in user's role in the firm. */
  role: FirmRoleSchema,
  members: z.array(FirmMemberSchema),
  clients: z.array(FirmClientSchema),
  /** Pending collaborator invitations; empty for collaborators. */
  invitations: z.array(FirmInvitationSchema),
});
export type Firm = z.infer<typeof FirmSchema>;

/** The firm as shown with the signed-in user (`/auth/me`). */
export const FirmRefSchema = z.object({ id: z.string(), name: z.string(), role: FirmRoleSchema });
export type FirmRef = z.infer<typeof FirmRefSchema>;

export const FirmInvitationInputSchema = z.object({ email: EmailSchema });

export const CreateClientInputSchema = z.object({
  name: z.string().trim().min(2, { message: 'Raison sociale requise' }).max(200),
  matriculeFiscal: z
    .string()
    .trim()
    .transform((v, ctx) => {
      const mf = normalizeMf(v);
      if (!mf) {
        ctx.addIssue({
          code: 'custom',
          message: 'Matricule fiscal invalide (ex. 1234567/A/A/M/000)',
        });
        return z.NEVER;
      }
      return mf;
    }),
  fiscalYear: z.number().int().min(2000).max(2100),
});
export type CreateClientInput = z.infer<typeof CreateClientInputSchema>;

export const AssignmentInputSchema = z.object({ userIds: z.array(z.string().uuid()).max(200) });

export const PortfolioStatusSchema = z.enum(['declared', 'blocked', 'ready', 'todo', 'no_year']);
export type PortfolioStatus = z.infer<typeof PortfolioStatusSchema>;

export const PortfolioRowSchema = z.object({
  tenantId: z.string(),
  name: z.string(),
  matriculeFiscal: z.string(),
  assignees: z.array(z.object({ userId: z.string(), name: z.string() })),
  status: PortfolioStatusSchema,
  month: z.string(),
  daysLeft: z.number().int(),
  draftCount: z.number().int(),
  earlierOpenMonths: z.array(z.string()),
  warnings: z.number().int(),
  drafts: z.number().int(),
  teifPending: z.number().int(),
  bankUnmatched: z.number().int(),
  /** Due on the 28th for the month (millimes string), null outside the fiscal years. */
  toPay: z.string().nullable(),
  tvaCredit: z.string().nullable(),
});
export type PortfolioRow = z.infer<typeof PortfolioRowSchema>;

export const CreatedFirmInvitationSchema = FirmInvitationSchema.extend({ link: z.string() });

/** What the invited collaborator sees before accepting. */
export const FirmInvitationPreviewSchema = z.object({
  firmName: z.string(),
  email: z.string(),
  invitedBy: z.string(),
  existingUser: z.boolean(),
});
export type FirmInvitationPreview = z.infer<typeof FirmInvitationPreviewSchema>;
