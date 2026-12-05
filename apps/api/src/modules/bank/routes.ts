import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { auth, requireAuth } from '../auth/session.js';
import {
  assignLine,
  ignoreLine,
  matchLine,
  suggestionsFor,
  transferBankLines,
  unmatchLine,
} from './matching.js';

const IdParams = z.object({ id: z.string().uuid() });
const Rate = z
  .string()
  .regex(/^\d{1,4}(\.\d{1,6})?$/, { message: 'Cours invalide' })
  .nullish();
const Tnd = z
  .string()
  .regex(/^\d+(\.\d{1,3})?$/, { message: 'Montant invalide' })
  .nullish();

export async function bankRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);
  const ids = (request: Parameters<typeof auth>[0]) => {
    const { tenantId, userId } = auth(request);
    return { tenantId, userId };
  };

  /** What this operation may settle: suggested invoices, all open ones, possible transfers. */
  app.get(
    '/bank-lines/:id/suggestions',
    { schema: { params: IdParams, querystring: z.object({ rate: Rate }) } },
    async (request) =>
      request.tenantTx((tx) => suggestionsFor(tx, request.params.id, request.query.rate ?? null)),
  );

  app.post(
    '/bank-lines/:id/match',
    {
      schema: {
        params: IdParams,
        body: z.object({
          itemLineIds: z.array(z.string().uuid()).min(1).max(20),
          rate: Rate,
          tnd: Tnd,
        }),
      },
    },
    async (request, reply) => {
      const result = await request.tenantTx((tx) =>
        matchLine(tx, ids(request), request.params.id, request.body),
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/bank-lines/:id/assign',
    {
      schema: {
        params: IdParams,
        body: z.object({
          accountId: z.string().uuid(),
          label: z.string().trim().max(200).nullish(),
          vatCode: z.string().max(20).nullish(),
          rate: Rate,
          tnd: Tnd,
        }),
      },
    },
    async (request, reply) => {
      const result = await request.tenantTx((tx) =>
        assignLine(tx, ids(request), request.params.id, request.body),
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/bank-lines/:id/transfer',
    {
      schema: { params: IdParams, body: z.object({ otherLineId: z.string().uuid(), rate: Rate }) },
    },
    async (request, reply) => {
      const result = await request.tenantTx((tx) =>
        transferBankLines(tx, ids(request), request.params.id, request.body),
      );
      return reply.status(201).send(result);
    },
  );

  app.post('/bank-lines/:id/ignore', { schema: { params: IdParams } }, async (request, reply) => {
    await request.tenantTx((tx) => ignoreLine(tx, request.params.id));
    return reply.status(204).send();
  });

  app.post('/bank-lines/:id/unmatch', { schema: { params: IdParams } }, async (request) =>
    request.tenantTx((tx) => unmatchLine(tx, ids(request), request.params.id)),
  );
}
