import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { isValidIsoDate } from '@compta/domain';
import { AppError, notFound } from '../../errors.js';
import { tenants } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { renderPdf } from '../../pdf/layout.js';
import { generalLedgerPdf, journalPdf, trialBalancePdf } from '../../pdf/reports.js';
import { requireAuth } from '../auth/session.js';
import { generalLedgerCsv, journalCsv, trialBalanceCsv } from './csv.js';
import { generalLedger, journalListing, trialBalance, type Range } from './queries.js';

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const RangeQuery = z.object({
  from: IsoDate,
  to: IsoDate,
  format: z.enum(['json', 'csv', 'pdf']).default('json'),
});

function checkRange({ from, to }: Range) {
  if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
    throw new AppError(400, 'INVALID_DATE', 'Date invalide');
  }
  if (from > to) {
    throw new AppError(400, 'INVALID_RANGE', 'La date de début doit précéder la date de fin');
  }
}

function sendCsv(reply: FastifyReply, name: string, range: Range, body: string) {
  return reply
    .header('content-type', 'text/csv; charset=utf-8')
    .header('content-disposition', `attachment; filename="${name}_${range.from}_${range.to}.csv"`)
    .send(body);
}

function sendPdf(reply: FastifyReply, name: string, range: Range, body: Buffer) {
  return reply
    .header('content-type', 'application/pdf')
    .header('content-disposition', `attachment; filename="${name}_${range.from}_${range.to}.pdf"`)
    .send(body);
}

/** The company for the PDF header; RLS returns only the caller's row. */
export async function company(tx: Tx) {
  const [row] = await tx
    .select({ name: tenants.name, matriculeFiscal: tenants.matriculeFiscal })
    .from(tenants);
  return row!;
}

export async function reportsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);

  app.get(
    '/reports/trial-balance',
    { schema: { querystring: RangeQuery } },
    async (request, reply) => {
      const { format, ...range } = request.query;
      checkRange(range);
      const [tb, co] = await request.tenantTx(
        async (tx) => [await trialBalance(tx, range), await company(tx)] as const,
      );
      if (format === 'pdf') {
        return sendPdf(reply, 'balance', range, await renderPdf(trialBalancePdf(co, tb)));
      }
      return format === 'csv' ? sendCsv(reply, 'balance', range, trialBalanceCsv(tb)) : tb;
    },
  );

  app.get(
    '/reports/general-ledger',
    { schema: { querystring: RangeQuery.extend({ accountId: z.string().uuid() }) } },
    async (request, reply) => {
      const { format, accountId, ...range } = request.query;
      checkRange(range);
      const [gl, co] = await request.tenantTx(
        async (tx) => [await generalLedger(tx, accountId, range), await company(tx)] as const,
      );
      if (!gl) throw notFound('Compte');
      if (format === 'pdf') {
        return sendPdf(
          reply,
          `grand-livre-${gl.account.code}`,
          range,
          await renderPdf(generalLedgerPdf(co, gl)),
        );
      }
      return format === 'csv'
        ? sendCsv(reply, `grand-livre-${gl.account.code}`, range, generalLedgerCsv(gl))
        : gl;
    },
  );

  app.get(
    '/reports/journal',
    { schema: { querystring: RangeQuery.extend({ journalId: z.string().uuid() }) } },
    async (request, reply) => {
      const { format, journalId, ...range } = request.query;
      checkRange(range);
      const [jl, co] = await request.tenantTx(
        async (tx) => [await journalListing(tx, journalId, range), await company(tx)] as const,
      );
      if (!jl) throw notFound('Journal');
      if (format === 'pdf') {
        return sendPdf(
          reply,
          `journal-${jl.journal.code}`,
          range,
          await renderPdf(journalPdf(co, jl)),
        );
      }
      return format === 'csv'
        ? sendCsv(reply, `journal-${jl.journal.code}`, range, journalCsv(jl))
        : jl;
    },
  );
}
