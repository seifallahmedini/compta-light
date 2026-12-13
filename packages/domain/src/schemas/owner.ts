import { z } from 'zod';

/** The company's automatic reading setting, as the owner space shows it. */
/** Where documents are read: Claude (Anthropic) or a model deployed on Azure AI Foundry. */
export const AiProviderSchema = z.enum(['anthropic', 'azure-openai']);
export type AiProvider = z.infer<typeof AiProviderSchema>;

export const AiSettingsSchema = z.object({
  /** A key is configured on the server: the feature exists. */
  available: z.boolean(),
  /** Who reads the documents, when available: the consent screen names it. */
  provider: AiProviderSchema.optional(),
  enabled: z.boolean(),
  enabledAt: z.string().nullable(),
  /** Who turned it on (name or e-mail). */
  enabledBy: z.string().nullable(),
});
export type AiSettings = z.infer<typeof AiSettingsSchema>;

export const AiSettingsInputSchema = z.object({ enabled: z.boolean() });
