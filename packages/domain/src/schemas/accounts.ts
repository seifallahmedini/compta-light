import { z } from 'zod';
import { SystemAccountRoleSchema } from '../systemAccounts.js';

export const AccountSchema = z.object({
  id: z.string(),
  code: z.string(),
  label: z.string(),
  parentId: z.string().nullable(),
  isPostable: z.boolean(),
  isArchived: z.boolean(),
  role: SystemAccountRoleSchema.nullable(),
});
export type Account = z.infer<typeof AccountSchema>;

export const CreateAccountInputSchema = z.object({
  parentId: z.string().uuid(),
  code: z.string().trim().regex(/^\d+$/, { message: 'Le numéro ne contient que des chiffres' }),
  label: z.string().trim().min(2, { message: 'Libellé requis' }).max(200),
});
export type CreateAccountInput = z.infer<typeof CreateAccountInputSchema>;

export const UpdateAccountInputSchema = z
  .object({
    label: z.string().trim().min(2, { message: 'Libellé requis' }).max(200).optional(),
    archived: z.boolean().optional(),
  })
  .refine((v) => v.label !== undefined || v.archived !== undefined, {
    message: 'Rien à modifier',
  });
export type UpdateAccountInput = z.infer<typeof UpdateAccountInputSchema>;

export const SystemAccountSchema = z.object({
  role: SystemAccountRoleSchema,
  accountId: z.string(),
  code: z.string(),
  label: z.string(),
});
export type SystemAccount = z.infer<typeof SystemAccountSchema>;

export const SetSystemAccountInputSchema = z.object({
  role: SystemAccountRoleSchema,
  accountId: z.string().uuid(),
});
