import { and, asc, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { Firm, FirmRef, FirmRole } from '@compta/domain';
import type { Db } from '../../db/client.js';
import {
  firmClients,
  firmInvitations,
  firmMembers,
  firms,
  memberships,
  tenants,
  users,
} from '../../db/schema/index.js';

/**
 * Firms on the system path (the app role cannot read these tables). Every function takes the
 * firm of the signed-in user, found by `membershipOf(userId)`: never a firm id from the client.
 */
export function firmsRepo(db: Db) {
  return {
    /** The user's firm and role, or null. */
    async membershipOf(userId: string): Promise<FirmRef | null> {
      const [row] = await db
        .select({ id: firms.id, name: firms.name, role: firmMembers.role })
        .from(firmMembers)
        .innerJoin(firms, eq(firms.id, firmMembers.firmId))
        .where(eq(firmMembers.userId, userId));
      return row ?? null;
    },

    async create(userId: string, name: string) {
      return db.transaction(async (tx) => {
        const [firm] = await tx.insert(firms).values({ name, createdBy: userId }).returning();
        await tx.insert(firmMembers).values({ firmId: firm!.id, userId, role: 'admin' });
        return firm!;
      });
    },

    /** Active client companies of the firm, with the collaborators who have access. */
    async clients(firmId: string) {
      const rows = await db
        .select({
          tenantId: tenants.id,
          name: tenants.name,
          matriculeFiscal: tenants.matriculeFiscal,
          createdAt: firmClients.createdAt,
        })
        .from(firmClients)
        .innerJoin(tenants, eq(tenants.id, firmClients.tenantId))
        .where(and(eq(firmClients.firmId, firmId), eq(firmClients.status, 'active')))
        .orderBy(asc(tenants.name));
      if (rows.length === 0) return [];
      const access = await db
        .select({ tenantId: memberships.tenantId, userId: memberships.userId })
        .from(memberships)
        .innerJoin(
          firmMembers,
          and(eq(firmMembers.userId, memberships.userId), eq(firmMembers.firmId, firmId)),
        )
        .where(
          and(
            inArray(
              memberships.tenantId,
              rows.map((r) => r.tenantId),
            ),
            eq(firmMembers.role, 'collaborator'),
          ),
        );
      return rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        assignees: access.filter((a) => a.tenantId === r.tenantId).map((a) => a.userId),
      }));
    },

    async members(firmId: string) {
      const rows = await db
        .select({
          userId: users.id,
          email: users.email,
          fullName: users.fullName,
          role: firmMembers.role,
          joinedAt: firmMembers.createdAt,
        })
        .from(firmMembers)
        .innerJoin(users, eq(users.id, firmMembers.userId))
        .where(eq(firmMembers.firmId, firmId))
        .orderBy(asc(firmMembers.createdAt));
      return rows.map((m) => ({ ...m, joinedAt: m.joinedAt.toISOString() }));
    },

    async pendingInvitations(firmId: string) {
      const rows = await db
        .select()
        .from(firmInvitations)
        .where(
          and(
            eq(firmInvitations.firmId, firmId),
            isNull(firmInvitations.acceptedAt),
            isNull(firmInvitations.revokedAt),
            gt(firmInvitations.expiresAt, new Date()),
          ),
        )
        .orderBy(asc(firmInvitations.createdAt));
      return rows.map((i) => ({
        id: i.id,
        email: i.email,
        createdAt: i.createdAt.toISOString(),
        expiresAt: i.expiresAt.toISOString(),
      }));
    },

    async view(ref: FirmRef): Promise<Firm> {
      return {
        id: ref.id,
        name: ref.name,
        role: ref.role,
        members: await this.members(ref.id),
        clients: await this.clients(ref.id),
        invitations: ref.role === 'admin' ? await this.pendingInvitations(ref.id) : [],
      };
    },
  };
}

export type FirmsRepo = ReturnType<typeof firmsRepo>;
export type { FirmRole };
