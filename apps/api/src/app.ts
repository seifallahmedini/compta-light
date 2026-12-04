import type { Writable } from 'node:stream';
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
import { healthRoutes } from './routes/health.js';

declare module 'fastify' {
  interface FastifyInstance {
    config: Config;
    pool: pg.Pool;
    db: Db;
  }
}

export interface BuildAppOptions {
  config: Config;
  pool: pg.Pool;
  logStream?: Writable;
}

export type App = FastifyInstance;

export async function buildApp({ config, pool, logStream }: BuildAppOptions): Promise<App> {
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
    trustProxy: true,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate('config', config);
  app.decorate('pool', pool);
  app.decorate('db', createDb(pool));

  registerErrorHandling(app);
  await app.register(healthRoutes);

  return app;
}
