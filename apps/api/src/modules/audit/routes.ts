import { and, desc, eq, like, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { AuditPageSchema, AuditQuerySchema } from '@compta/domain';
import { auditEvents, users } from '../../db/schema/index.js';
import { auth, requireAuth } from '../auth/session.js';

/** `member` covers invitations too. */
const FAMILY_PREFIXES: Record<string, string[]> = {
  entry: ['entry.'],
  import: ['import.', 'document.', 'pack.'],
  period: ['period.', 'fiscal_year.'],
  member: ['member.', 'invitation.', 'firm.', 'ai.'],
};

export async function auditRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  /**
   * The company's history, newest first. Read on the system connection (actor names live in
   * `users`) and always filtered by the session's tenant. Owner and accountant both see it.
   */
  app.get(
    '/audit-events',
    {
      preHandler: requireAuth,
      schema: { querystring: AuditQuerySchema, response: { 200: AuditPageSchema } },
    },
    async (request) => {
      const { tenantId } = auth(request);
      const { family, before, limit } = request.query;
      const conditions = [eq(auditEvents.tenantId, tenantId)];
      if (family) {
        conditions.push(
          or(...FAMILY_PREFIXES[family]!.map((p) => like(auditEvents.action, `${p}%`)))!,
        );
      }
      if (before) {
        // Keyset paging on (created_at, id), compared in SQL to keep microsecond precision:
        // events written in one transaction share the same created_at.
        conditions.push(
          sql`(${auditEvents.createdAt}, ${auditEvents.id}) < (select a.created_at, a.id from audit_events a where a.id = ${before} and a.tenant_id = ${tenantId})`,
        );
      }
      const rows = await app.db
        .select({
          id: auditEvents.id,
          at: auditEvents.createdAt,
          action: auditEvents.action,
          targetType: auditEvents.targetType,
          targetId: auditEvents.targetId,
          details: auditEvents.details,
          actorId: users.id,
          actorName: users.fullName,
          actorEmail: users.email,
        })
        .from(auditEvents)
        .leftJoin(users, eq(users.id, auditEvents.userId))
        .where(and(...conditions))
        .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        events: page.map((r) => ({
          id: r.id,
          at: r.at.toISOString(),
          action: r.action,
          actor: r.actorId
            ? { id: r.actorId, name: r.actorName || r.actorEmail!, email: r.actorEmail! }
            : null,
          targetType: r.targetType,
          targetId: r.targetId,
          details: r.details,
        })),
        nextCursor: rows.length > limit && last ? last.id : null,
      };
    },
  );
}
