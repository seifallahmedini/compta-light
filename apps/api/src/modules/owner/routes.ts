import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AiSettingsInputSchema,
  AiSettingsSchema,
  isValidIsoDate,
  YearEndForecastSchema,
} from '@compta/domain';
import { requireRole } from '../auth/session.js';
import { aiSettings, setAiReading } from './aiSettings.js';
import { requireAuth } from '../auth/session.js';
import { tunisToday } from '../dashboard/queries.js';
import { ownerForecast } from './forecast.js';
import { auth } from '../auth/session.js';
import { yearPack } from './pack.js';

/** The owner space: year-end forecast and, later, the year pack. */
export async function ownerRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);

  const today = (asked: string | undefined) =>
    app.config.NODE_ENV === 'test' && asked && isValidIsoDate(asked) ? asked : tunisToday();

  app.get(
    '/owner/forecast',
    {
      schema: {
        querystring: z.object({
          project: z.enum(['true', 'false']).default('true'),
          // `today` lets tests fix the date; it is ignored outside tests.
          today: z.string().optional(),
        }),
        response: { 200: YearEndForecastSchema },
      },
    },
    async (request) =>
      request.tenantTx((tx) =>
        ownerForecast(tx, today(request.query.today), request.query.project === 'true'),
      ),
  );

  /** The year's file for the accountant, as a zip download. */
  app.get(
    '/owner/pack',
    {
      schema: {
        querystring: z.object({
          year: z.coerce.number().int().min(2000).max(2100),
          // `maxBytes` lets tests lower the size cap; it is ignored outside tests.
          maxBytes: z.coerce.number().int().positive().optional(),
        }),
      },
    },
    async (request, reply) => {
      const { tenantId, userId } = auth(request);
      const cap = app.config.NODE_ENV === 'test' ? request.query.maxBytes : undefined;
      const { fileName, zip } = await request.tenantTx((tx) =>
        yearPack(tx, { tenantId, userId }, request.query.year, cap),
      );
      return reply
        .header('content-type', 'application/zip')
        .header('content-disposition', `attachment; filename="${fileName}"`)
        .send(Buffer.from(zip));
    },
  );

  /** Automatic reading of documents: its state for everyone, changed by the owner only. */
  app.get(
    '/owner/ai-settings',
    { schema: { response: { 200: AiSettingsSchema } } },
    async (request) => request.tenantTx((tx) => aiSettings(tx, app.db, app.ai?.provider ?? null)),
  );

  app.put(
    '/owner/ai-settings',
    {
      preHandler: requireRole('owner'),
      schema: { body: AiSettingsInputSchema, response: { 200: AiSettingsSchema } },
    },
    async (request) => {
      const { tenantId, userId } = auth(request);
      return request.tenantTx((tx) =>
        setAiReading(
          tx,
          app.db,
          { tenantId, userId },
          app.ai?.provider ?? null,
          request.body.enabled,
        ),
      );
    },
  );
}
