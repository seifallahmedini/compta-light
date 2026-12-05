import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AssignmentInputSchema, CreateClientInputSchema } from '@compta/domain';
import { recordAudit } from '../../audit.js';
import type { Db } from '../../db/client.js';
import { firmClients, firmMembers, memberships, sessions, users } from '../../db/schema/index.js';
import { AppError, notFound } from '../../errors.js';
import { revokeClientAccess } from './invitations.js';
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

/** An active client of the firm, or 404 (another firm's client looks like nothing). */
export async function activeClient(db: Db, firmId: string, tenantId: string) {
  const [link] = await db
    .select()
    .from(firmClients)
    .where(
      and(
        eq(firmClients.firmId, firmId),
        eq(firmClients.tenantId, tenantId),
        eq(firmClients.status, 'active'),
      ),
    );
  if (!link) throw notFound('Dossier client');
  return link;
}

export async function firmClientAdminRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const db = app.db;
  const params = z.object({ tenantId: z.string().uuid() });

  /** Sets which collaborators work on a client (admins always have access). */
  app.put(
    '/firm/clients/:tenantId/assignees',
    { preHandler: requireUser, schema: { params, body: AssignmentInputSchema } },
    async (request, reply) => {
      const firm = await myFirm(db, request, true);
      const { userId: by } = user(request);
      const { tenantId } = request.params;
      await activeClient(db, firm.id, tenantId);
      const collaborators = await db
        .select({ userId: firmMembers.userId, email: users.email, fullName: users.fullName })
        .from(firmMembers)
        .innerJoin(users, eq(users.id, firmMembers.userId))
        .where(and(eq(firmMembers.firmId, firm.id), eq(firmMembers.role, 'collaborator')));
      const known = new Map(collaborators.map((c) => [c.userId, c]));
      const wanted = new Set(request.body.userIds);
      if ([...wanted].some((id) => !known.has(id))) {
        throw new AppError(
          400,
          'NOT_A_COLLABORATOR',
          'Cette personne ne fait pas partie du cabinet',
        );
      }
      await db.transaction(async (tx) => {
        const current = known.size
          ? await tx
              .select({ userId: memberships.userId })
              .from(memberships)
              .where(
                and(
                  eq(memberships.tenantId, tenantId),
                  inArray(memberships.userId, [...known.keys()]),
                ),
              )
          : [];
        const has = new Set(current.map((c) => c.userId));
        for (const id of wanted) {
          if (has.has(id)) continue;
          await tx.insert(memberships).values({ tenantId, userId: id, role: 'accountant' });
          await recordAudit(tx, {
            tenantId,
            userId: by,
            action: 'firm.access_granted',
            targetType: 'member',
            targetId: id,
            details: { email: known.get(id)!.email, name: known.get(id)!.fullName },
          });
        }
        for (const id of has) {
          if (wanted.has(id)) continue;
          await revokeClientAccess(tx as unknown as Db, {
            firmId: firm.id,
            userId: id,
            by,
            tenantIds: [tenantId],
          });
        }
      });
      return reply.status(204).send();
    },
  );

  /** Takes a client out of the portfolio: every firm member loses access at once. */
  app.post(
    '/firm/clients/:tenantId/end',
    { preHandler: requireUser, schema: { params } },
    async (request, reply) => {
      const firm = await myFirm(db, request, true);
      const { userId: by } = user(request);
      const { tenantId } = request.params;
      const link = await activeClient(db, firm.id, tenantId);
      await db.transaction(async (tx) => {
        await tx
          .update(firmClients)
          .set({ status: 'ended', endedAt: new Date(), endedBy: by })
          .where(eq(firmClients.id, link.id));
        const staff = await tx
          .select({ userId: firmMembers.userId })
          .from(firmMembers)
          .where(eq(firmMembers.firmId, firm.id));
        const ids = staff.map((s) => s.userId);
        // Firm staff hold `accountant` memberships; a staff member who is also the company's own
        // gérant keeps that role.
        await tx
          .delete(memberships)
          .where(
            and(
              eq(memberships.tenantId, tenantId),
              eq(memberships.role, 'accountant'),
              inArray(memberships.userId, ids),
            ),
          );
        // The admin doing it stays signed in, to the firm only; every other staff session on
        // this company ends now.
        await tx
          .update(sessions)
          .set({ tenantId: null })
          .where(and(eq(sessions.id, user(request).sessionId), eq(sessions.tenantId, tenantId)));
        await tx
          .delete(sessions)
          .where(and(eq(sessions.tenantId, tenantId), inArray(sessions.userId, ids)));
        await recordAudit(tx, {
          tenantId,
          userId: by,
          action: 'firm.client_ended',
          targetType: 'firm',
          targetId: firm.id,
          details: { firmName: firm.name },
        });
      });
      return reply.status(204).send();
    },
  );
}
