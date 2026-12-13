import type { Writable } from 'node:stream';
import { dashboardRoutes } from './modules/dashboard/routes.js';
import { firmRoutes } from './modules/firms/routes.js';
import { firmInvitationRoutes } from './modules/firms/invitations.js';
import { firmClientAdminRoutes, firmClientRoutes } from './modules/firms/clients.js';
import { firmPortfolioRoutes } from './modules/firms/portfolio.js';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type pg from 'pg';
import type { Config } from './config.js';
import { createDb, type Db } from './db/client.js';
import { registerErrorHandling } from './plugins/errors.js';
import { registerTenantContext } from './plugins/tenant.js';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { accountsRoutes } from './modules/accounts/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { membersRoutes } from './modules/members/routes.js';
import { auditRoutes } from './modules/audit/routes.js';
import { companyRoutes } from './modules/company/routes.js';
import { entriesRoutes } from './modules/entries/routes.js';
import { reportsRoutes } from './modules/reports/routes.js';
import { taxRoutes } from './modules/tax/routes.js';
import { partnersRoutes } from './modules/partners/routes.js';
import { quickEntryRoutes } from './modules/entries/quick.js';
import { importsRoutes } from './modules/imports/routes.js';
import { bankRoutes } from './modules/bank/routes.js';
import { periodsRoutes } from './modules/periods/routes.js';
import { ownerRoutes } from './modules/owner/routes.js';
import { documentsRoutes } from './modules/documents/routes.js';
import { registerSessionHook } from './modules/auth/session.js';
import { healthRoutes } from './routes/health.js';
import { testSupportRoutes } from './routes/testSupport.js';
import { createAnthropicReader } from './ai/anthropic.js';
import { createAzureOpenAiReader } from './ai/azureOpenAi.js';
import { CAFE_TICKET_READING, createFakeReader } from './ai/fake.js';
import type { ReceiptReader } from './ai/reader.js';

declare module 'fastify' {
  interface FastifyInstance {
    config: Config;
    pool: pg.Pool;
    db: Db;
    /** Called inside sign-up after the tenant exists (seeds its chart of accounts, journals...). */
    onTenantCreated: (tenantId: string) => Promise<void>;
    /** Reads documents with an AI model; null when no key is configured. */
    ai: ReceiptReader | null;
  }
}

export interface BuildAppOptions {
  config: Config;
  pool: pg.Pool;
  logStream?: Writable;
  /** Tests pass a fake reader (or null); otherwise it follows the configuration. */
  ai?: ReceiptReader | null;
}

export type App = FastifyInstance;

/**
 * The reader the configuration asks for: a model on Azure AI Foundry, Claude with a key, the e2e
 * fake in tests, else none.
 */
export function readerFromConfig(config: Config): ReceiptReader | null {
  if (config.AI_FAKE) {
    if (config.NODE_ENV !== 'test') throw new Error('AI_FAKE is for tests only');
    return createFakeReader(() => CAFE_TICKET_READING);
  }
  if (config.AI_PROVIDER === 'azure-openai') {
    return createAzureOpenAiReader({
      endpoint: config.AZURE_OPENAI_ENDPOINT!,
      apiKey: config.AZURE_OPENAI_API_KEY!,
      timeoutMs: config.AI_TIMEOUT_MS,
    });
  }
  if (!config.ANTHROPIC_API_KEY) return null;
  return createAnthropicReader({
    apiKey: config.ANTHROPIC_API_KEY,
    timeoutMs: config.AI_TIMEOUT_MS,
  });
}

export async function buildApp({ config, pool, logStream, ai }: BuildAppOptions): Promise<App> {
  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      redact: {
        paths: [
          'password',
          '*.password',
          'req.headers.cookie',
          'req.headers.authorization',
          'res.headers["set-cookie"]',
        ],
        censor: '[Redacted]',
      },
      ...(logStream ? { stream: logStream } : {}),
    },
    // Fastify accepts a hop count at runtime; its types only list boolean | string.
    trustProxy: config.TRUST_PROXY as boolean | string,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate('config', config);
  app.decorate('pool', pool);
  app.decorate('db', createDb(pool));

  app.decorate('onTenantCreated', async (_tenantId: string) => {});
  app.decorate('ai', ai === undefined ? readerFromConfig(config) : ai);

  registerErrorHandling(app);
  await app.register(cookie, { secret: config.SESSION_SECRET });
  await app.register(rateLimit, { global: false });
  registerSessionHook(app);
  registerTenantContext(app);

  await app.register(healthRoutes);
  await app.register(authRoutes);
  await app.register(membersRoutes);
  await app.register(auditRoutes);
  await app.register(companyRoutes);
  await app.register(accountsRoutes);
  await app.register(periodsRoutes);
  await app.register(entriesRoutes);
  await app.register(reportsRoutes);
  await app.register(taxRoutes);
  await app.register(partnersRoutes);
  await app.register(quickEntryRoutes);
  await app.register(importsRoutes);
  await app.register(bankRoutes);
  await app.register(dashboardRoutes);
  await app.register(ownerRoutes);
  await app.register(documentsRoutes);
  await app.register(firmRoutes);
  await app.register(firmInvitationRoutes);
  await app.register(firmClientRoutes);
  await app.register(firmClientAdminRoutes);
  await app.register(firmPortfolioRoutes);
  if (config.NODE_ENV === 'test') await app.register(testSupportRoutes);

  return app;
}
