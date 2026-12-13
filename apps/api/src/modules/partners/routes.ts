import { and, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { PartnerInputSchema, PartnerKindSchema, PartnerSchema, TAX_RATES } from '@compta/domain';
import { accounts, partners } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { pgErrorCode, UNIQUE_VIOLATION } from '../../db/pgError.js';
import { AppError, conflict, notFound } from '../../errors.js';
import { auth, requireAuth } from '../auth/session.js';

const IdParams = z.object({ id: z.string().uuid() });
const ListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  kind: PartnerKindSchema.optional(),
  archived: z.enum(['true', 'false']).optional(),
});

const columns = {
  id: partners.id,
  kind: partners.kind,
  name: partners.name,
  matriculeFiscal: partners.matriculeFiscal,
  address: partners.address,
  rsCode: partners.rsCode,
  defaultAccountId: partners.defaultAccountId,
  defaultTaxCode: partners.defaultTaxCode,
  isArchived: partners.isArchived,
};

function checkTaxCode(code: string | null) {
  if (code && !TAX_RATES.some((r) => r.kind === 'TVA' && r.code === code)) {
    throw new AppError(400, 'TAX_CODE_UNKNOWN', `Taux de TVA inconnu : ${code}`);
  }
}

function checkRsCode(code: string | null) {
  if (code && !TAX_RATES.some((r) => r.kind === 'RS' && r.code === code)) {
    throw new AppError(400, 'RS_CODE_UNKNOWN', `Retenue à la source inconnue : ${code}`);
  }
}

/** The usual account must be one of the company's postable, active accounts (checked under RLS). */
async function checkAccount(tx: Tx, accountId: string | null) {
  if (!accountId) return;
  const [account] = await tx.select().from(accounts).where(eq(accounts.id, accountId));
  if (!account || !account.isPostable || account.archivedAt) {
    throw new AppError(400, 'ACCOUNT_NOT_POSTABLE', 'Choisissez un compte imputable et actif');
  }
}

const mfTaken = (error: unknown) =>
  pgErrorCode(error) === UNIQUE_VIOLATION
    ? conflict('PARTNER_MF_TAKEN', 'Un tiers avec ce matricule fiscal existe déjà')
    : error;

export async function partnersRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);

  /**
   * Search by name (accents ignored) or matricule fiscal (separators ignored).
   * "client" also lists partners that are both; same for "supplier".
   */
  app.get(
    '/partners',
    { schema: { querystring: ListQuery, response: { 200: z.array(PartnerSchema) } } },
    async (request) => {
      const { q, kind, archived } = request.query;
      const where: SQL[] = [eq(partners.isArchived, archived === 'true')];
      if (kind && kind !== 'both')
        where.push(or(eq(partners.kind, kind), eq(partners.kind, 'both'))!);
      if (q) {
        const mf = q.toUpperCase().replace(/[\s/.-]/g, '');
        where.push(
          or(
            sql`unaccent(${partners.name}) ilike unaccent(${'%' + q + '%'})`,
            mf ? ilike(partners.matriculeFiscal, `%${mf}%`) : undefined,
          )!,
        );
      }
      return request.tenantTx((tx) =>
        tx
          .select(columns)
          .from(partners)
          .where(and(...where))
          .orderBy(sql`unaccent(lower(${partners.name}))`)
          .limit(500),
      );
    },
  );

  app.get(
    '/partners/:id',
    { schema: { params: IdParams, response: { 200: PartnerSchema } } },
    async (request) => {
      const [row] = await request.tenantTx((tx) =>
        tx.select(columns).from(partners).where(eq(partners.id, request.params.id)),
      );
      if (!row) throw notFound('Tiers');
      return row;
    },
  );

  app.post(
    '/partners',
    { schema: { body: PartnerInputSchema, response: { 201: PartnerSchema } } },
    async (request, reply) => {
      checkRsCode(request.body.rsCode);
      checkTaxCode(request.body.defaultTaxCode);
      const { tenantId } = auth(request);
      const [row] = await request
        .tenantTx(async (tx) => {
          await checkAccount(tx, request.body.defaultAccountId);
          return tx
            .insert(partners)
            .values({ ...request.body, tenantId })
            .returning(columns);
        })
        .catch((e: unknown) => {
          throw mfTaken(e);
        });
      return reply.status(201).send(row!);
    },
  );

  app.put(
    '/partners/:id',
    { schema: { params: IdParams, body: PartnerInputSchema, response: { 200: PartnerSchema } } },
    async (request) => {
      checkRsCode(request.body.rsCode);
      checkTaxCode(request.body.defaultTaxCode);
      const [row] = await request
        .tenantTx(async (tx) => {
          await checkAccount(tx, request.body.defaultAccountId);
          return tx
            .update(partners)
            .set(request.body)
            .where(eq(partners.id, request.params.id))
            .returning(columns);
        })
        .catch((e: unknown) => {
          throw mfTaken(e);
        });
      if (!row) throw notFound('Tiers');
      return row;
    },
  );
}
