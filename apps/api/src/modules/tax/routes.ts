import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { asc } from 'drizzle-orm';
import { z } from 'zod';
import { TaxRateSchema } from '@compta/domain';
import { taxRates } from '../../db/schema/index.js';
import { requireAuth } from '../auth/session.js';

export async function taxRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);

  /** Every rate version; the client picks the one in force for a date with `rateFor`. */
  app.get(
    '/tax-rates',
    { schema: { response: { 200: z.array(TaxRateSchema) } } },
    async (request) =>
      request.tenantTx((tx) =>
        tx
          .select()
          .from(taxRates)
          .orderBy(asc(taxRates.kind), asc(taxRates.code), asc(taxRates.validFrom)),
      ),
  );
}
