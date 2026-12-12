import { asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  FiscalYearInputSchema,
  FiscalYearSchema,
  Money,
  PreviousIsInputSchema,
  TaxSummarySchema,
  UnlockInputSchema,
  type FiscalYear,
} from '@compta/domain';
import { fiscalYears, periods } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { pgErrorCode, UNIQUE_VIOLATION } from '../../db/pgError.js';
import { conflict, notFound } from '../../errors.js';
import { recordAudit } from '../../audit.js';
import { lockPeriod, unlockPeriod } from './lock.js';
import { openFiscalYear } from './fiscalYears.js';
import { auth, requireAuth, requireRole } from '../auth/session.js';

async function listFiscalYears(tx: Tx): Promise<FiscalYear[]> {
  const years = await tx.select().from(fiscalYears).orderBy(asc(fiscalYears.year));
  const allPeriods = await tx
    .select({
      id: periods.id,
      fiscalYearId: periods.fiscalYearId,
      month: periods.month,
      startDate: periods.startDate,
      endDate: periods.endDate,
      status: periods.status,
    })
    .from(periods)
    .orderBy(asc(periods.startDate));
  return years.map((y) => ({
    id: y.id,
    year: y.year,
    startDate: y.startDate,
    endDate: y.endDate,
    periods: allPeriods
      .filter((p) => p.fiscalYearId === y.id)
      .map(({ fiscalYearId: _f, ...p }) => p),
  }));
}

export async function periodsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);

  app.get(
    '/fiscal-years',
    { schema: { response: { 200: z.array(FiscalYearSchema) } } },
    async (request) => request.tenantTx(listFiscalYears),
  );

  app.post(
    '/fiscal-years',
    { schema: { body: FiscalYearInputSchema, response: { 201: FiscalYearSchema } } },
    async (request, reply) => {
      const { tenantId } = auth(request);
      const { year } = request.body;
      const created = await request.tenantTx(async (tx) => {
        try {
          const id = await openFiscalYear(tx, tenantId, year);
          return (await listFiscalYears(tx)).find((y) => y.id === id)!;
        } catch (error) {
          if (pgErrorCode(error) === UNIQUE_VIOLATION) {
            throw conflict('FISCAL_YEAR_EXISTS', `L’exercice ${year} existe déjà`);
          }
          throw error;
        }
      });
      return reply.status(201).send(created);
    },
  );

  const IdParams = z.object({ id: z.string().uuid() });

  /** Owner or accountant: last year's IS, the base of this year's instalments (null = first year). */
  app.put(
    '/fiscal-years/:id/previous-is',
    {
      schema: {
        params: IdParams,
        body: PreviousIsInputSchema,
        response: { 200: z.object({ id: z.string(), previousIs: z.string().nullable() }) },
      },
    },
    async (request) => {
      const { tenantId, userId } = auth(request);
      const value =
        request.body.previousIs === null
          ? null
          : Money.fromString(request.body.previousIs).toString();
      return request.tenantTx(async (tx) => {
        const [fy] = await tx
          .update(fiscalYears)
          .set({ previousIs: value })
          .where(eq(fiscalYears.id, request.params.id))
          .returning({ id: fiscalYears.id, year: fiscalYears.year });
        if (!fy) throw notFound('Exercice');
        await recordAudit(tx, {
          tenantId,
          userId,
          action: 'fiscal_year.previous_is_set',
          targetType: 'fiscal_year',
          targetId: fy.id,
          details: { year: fy.year, previousIs: value },
        });
        return { id: fy.id, previousIs: value };
      });
    },
  );

  /** Owner or accountant: stores the month's tax summary and blocks posting into it. */
  app.post(
    '/periods/:id/lock',
    { schema: { params: IdParams, response: { 200: TaxSummarySchema } } },
    async (request) => {
      const { tenantId, userId } = auth(request);
      return request.tenantTx((tx) => lockPeriod(tx, { tenantId, userId }, request.params.id));
    },
  );

  /** Owner only, with a reason kept in the audit log. */
  app.post(
    '/periods/:id/unlock',
    { preHandler: requireRole('owner'), schema: { params: IdParams, body: UnlockInputSchema } },
    async (request, reply) => {
      const { tenantId, userId } = auth(request);
      await request.tenantTx((tx) =>
        unlockPeriod(tx, { tenantId, userId }, request.params.id, request.body.reason),
      );
      return reply.status(204).send();
    },
  );
}
