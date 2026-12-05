import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { DashboardSchema, isValidIsoDate } from '@compta/domain';
import { requireAuth } from '../auth/session.js';
import { dashboard, tunisToday } from './queries.js';

export async function dashboardRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);

  app.get(
    '/dashboard',
    {
      schema: {
        // `today` lets tests fix the date; it is ignored outside tests.
        querystring: z.object({ today: z.string().optional() }),
        response: { 200: DashboardSchema },
      },
    },
    async (request) => {
      const asked = request.query.today;
      const today =
        app.config.NODE_ENV === 'test' && asked && isValidIsoDate(asked) ? asked : tunisToday();
      return request.tenantTx((tx) => dashboard(tx, today));
    },
  );
}
