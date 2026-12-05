import { z } from 'zod';

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'Adresse e-mail invalide' }));

export const PasswordSchema = z
  .string()
  .min(10, { message: 'Le mot de passe doit contenir au moins 10 caractères' })
  .max(200);

export const SignupInputSchema = z.object({
  companyName: z.string().trim().min(2, { message: 'Raison sociale requise' }).max(200),
  matriculeFiscal: z.string().trim().min(1, { message: 'Matricule fiscal requis' }).max(30),
  fullName: z.string().trim().max(200).optional(),
  email: EmailSchema,
  password: PasswordSchema,
});
export type SignupInput = z.infer<typeof SignupInputSchema>;

export const LoginInputSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

export const MemberRoleSchema = z.enum(['owner', 'accountant']);
export type MemberRole = z.infer<typeof MemberRoleSchema>;

export const MeSchema = z.object({
  user: z.object({ id: z.string(), email: z.string(), fullName: z.string().nullable() }),
  /** Null for a firm member signed in to the firm only (no client file open). */
  tenant: z.object({ id: z.string(), name: z.string(), matriculeFiscal: z.string() }).nullable(),
  role: MemberRoleSchema.nullable(),
  memberships: z.array(
    z.object({ tenantId: z.string(), tenantName: z.string(), role: MemberRoleSchema }),
  ),
  /** The user's accounting firm, if they belong to one. */
  firm: z
    .object({ id: z.string(), name: z.string(), role: z.enum(['admin', 'collaborator']) })
    .nullable(),
});
export type Me = z.infer<typeof MeSchema>;
