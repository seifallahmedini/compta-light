import { z } from 'zod';

const ConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).default(3000),
  DATABASE_URL: z.string().url(),
  SESSION_SECRET: z.string().min(32),
  WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /**
   * Which proxies may set X-Forwarded-For (it decides the client IP the rate limits use):
   * "false" (default, direct exposure), a hop count ("1" behind one load balancer), or
   * addresses/CIDRs ("127.0.0.1,10.0.0.0/8"). "true" is refused: any client could then pick
   * its own IP and get a fresh rate-limit bucket on every request.
   */
  TRUST_PROXY: z
    .string()
    .default('false')
    .refine((v) => v.trim() !== 'true', {
      message: 'TRUST_PROXY=true laisserait chaque client choisir son adresse IP',
    })
    .transform((v): boolean | number | string => {
      const s = v.trim();
      if (s === 'false' || s === '') return false;
      if (/^\d+$/.test(s)) return Number(s);
      return s;
    }),
  /**
   * Automatic reading of documents. Without a key the feature does not exist; with one, each
   * company still has to turn it on (off by default).
   */
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  AI_MODEL: z.string().min(1).default('claude-haiku-5-5'),
  /** Second reading when the first fails the checks. */
  AI_FALLBACK_MODEL: z.string().min(1).default('claude-sonnet-5-5'),
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(20000),
  /** e2e only: a fixed fake reader instead of a real call (refused outside NODE_ENV=test). */
  AI_FAKE: z.enum(['cafe']).optional(),
});

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return ConfigSchema.parse(env);
}
