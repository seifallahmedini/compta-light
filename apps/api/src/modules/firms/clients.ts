import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { CreateClientInputSchema } from '@compta/domain';
import { recordAudit } from '../../audit.js';
import { firmClients, firmMembers, memberships } from '../../db/schema/index.js';
import { createTenant } from '../auth/repo.js';
import { requireUser, user } from '../auth/session.js';
import { openFiscalYear } from '../periods/fiscalYears.js';
import { myFirm } from './access.js';

export async function firmClientRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const db = app.db;

  /**
   * A new client company for the firm: seeded, its first fiscal year open, linked to the firm,
   * with access for its creator and the firm's admins. One transaction on the system path.
   */
  app.post(
    '/firm/clients',
    {
      preHandler: requireUser,
      schema: {
        body: CreateClientInputSchema,
        response: { 201: z.object({ tenantId: z.string() }) },
      },
    },
    async (request, reply) => {
      const firm = await myFirm(db, request);
      const { userId } = user(request);
      const { name, matriculeFiscal, fiscalYear } = request.body;
      const tenantId = await db.transaction(async (tx) => {
        const tenant = await createTenant(tx, name, matriculeFiscal);
        await openFiscalYear(tx, tenant.id, fiscalYear);
        await tx
          .insert(firmClients)
          .values({ firmId: firm.id, tenantId: tenant.id, createdBy: userId });
        const admins = await tx
          .select({ userId: firmMembers.userId })
          .from(firmMembers)
          .where(and(eq(firmMembers.firmId, firm.id), eq(firmMembers.role, 'admin')));
        const access = new Set([userId, ...admins.map((a) => a.userId)]);
        await tx.insert(memberships).values(
          [...access].map((u) => ({
            tenantId: tenant.id,
            userId: u,
            role: 'accountant' as const,
          })),
        );
        await recordAudit(tx, {
          tenantId: tenant.id,
          userId,
          action: 'firm.client_created',
          targetType: 'firm',
          targetId: firm.id,
          details: { firmName: firm.name, fiscalYear },
        });
        return tenant.id;
      });
      return reply.status(201).send({ tenantId });
    },
  );
}
