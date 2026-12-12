import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { isValidIsoDate, YearEndForecastSchema } from '@compta/domain';
import { requireAuth } from '../auth/session.js';
import { tunisToday } from '../dashboard/queries.js';
import { ownerForecast } from './forecast.js';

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
}
