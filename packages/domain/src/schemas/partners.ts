import { z } from 'zod';
import { normalizeMf, validateMf } from '../matriculeFiscal.js';

export const PartnerKindSchema = z.enum(['client', 'supplier', 'both']);
export type PartnerKind = z.infer<typeof PartnerKindSchema>;

const MF_MESSAGES = {
  MF_FORMAT:
    'Matricule fiscal invalide : 7 chiffres, une lettre, puis le code TVA, la catégorie et 000 (ex. 1234567A/A/M/000)',
  MF_ESTABLISHMENT:
    'Établissement secondaire : la catégorie doit être E et le numéro différent de 000',
} as const;

/** Optional MF, validated and stored in canonical form. Empty means none (individuals). */
const MfInput = z
  .string()
  .trim()
  .nullish()
  .transform((v, ctx) => {
    if (!v) return null;
    const error = validateMf(v);
    if (error) {
      ctx.addIssue({ code: 'custom', message: MF_MESSAGES[error] });
      return z.NEVER;
    }
    return normalizeMf(v);
  });

export const PartnerInputSchema = z.object({
  kind: PartnerKindSchema,
  name: z.string().trim().min(2, { message: 'Nom requis' }).max(200),
  matriculeFiscal: MfInput,
  address: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((v) => v || null),
  /** Withholding usually applied when paying this supplier (e.g. RS_HON_3). */
  rsCode: z
    .string()
    .trim()
    .max(20)
    .nullish()
    .transform((v) => v || null),
  /** Usual account for this partner's lines (expense for a supplier). */
  defaultAccountId: z
    .string()
    .uuid()
    .nullish()
    .transform((v) => v || null),
  /** Usual TVA code on this partner's invoices (e.g. TVA19). */
  defaultTaxCode: z
    .string()
    .trim()
    .max(20)
    .nullish()
    .transform((v) => v || null),
  isArchived: z.boolean().default(false),
});
export type PartnerInput = z.input<typeof PartnerInputSchema>;

export const PartnerSchema = z.object({
  id: z.string(),
  kind: PartnerKindSchema,
  name: z.string(),
  matriculeFiscal: z.string().nullable(),
  address: z.string().nullable(),
  rsCode: z.string().nullable(),
  defaultAccountId: z.string().nullable(),
  defaultTaxCode: z.string().nullable(),
  isArchived: z.boolean(),
});
export type Partner = z.infer<typeof PartnerSchema>;
