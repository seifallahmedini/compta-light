import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { asc } from 'drizzle-orm';
import { z } from 'zod';
import { TaxRateSchema, TaxSummaryQuerySchema } from '@compta/domain';
import { renderPdf } from '../../pdf/layout.js';
import { taxSummaryPdf } from '../../pdf/taxSummary.js';
import { company } from '../reports/routes.js';
import { monthTaxSummary } from './summary.js';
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

  /** The month's TVA / RS summary: stored when the month is locked, computed otherwise. */
  app.get(
    '/tax/summary',
    { schema: { querystring: TaxSummaryQuerySchema } },
    async (request, reply) => {
      const { month, format } = request.query;
      const [summary, co] = await request.tenantTx(
        async (tx) => [await monthTaxSummary(tx, month), await company(tx)] as const,
      );
      if (format === 'pdf') {
        return reply
          .header('content-type', 'application/pdf')
          .header('content-disposition', `attachment; filename="recap-tva-rs_${month}.pdf"`)
          .send(await renderPdf(taxSummaryPdf(co, summary)));
      }
      return summary;
    },
  );
}
