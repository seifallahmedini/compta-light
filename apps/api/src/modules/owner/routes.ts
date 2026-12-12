import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { isValidIsoDate, YearEndForecastSchema } from '@compta/domain';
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
}
