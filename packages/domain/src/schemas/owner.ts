import { z } from 'zod';

/** The company's automatic reading setting, as the owner space shows it. */
export const AiSettingsSchema = z.object({
  /** A key is configured on the server: the feature exists. */
  available: z.boolean(),
  enabled: z.boolean(),
  enabledAt: z.string().nullable(),
  /** Who turned it on (name or e-mail). */
  enabledBy: z.string().nullable(),
});
export type AiSettings = z.infer<typeof AiSettingsSchema>;

export const AiSettingsInputSchema = z.object({ enabled: z.boolean() });
