import { and, asc, eq, gt } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import type { Tx } from '../../db/withTenant.js';
import { firmMembers, memberships, sessions, tenants, users } from '../../db/schema/index.js';
import type { MemberRole } from '@compta/domain';
import { seedTenantChart } from '../../seed/chart.js';
import { seedTenantJournals } from '../../seed/journals.js';

/** A new company with its chart of accounts and journals (sign-up, or a firm's new client). */
export async function createTenant(tx: Tx, name: string, matriculeFiscal: string) {
  const [tenant] = await tx.insert(tenants).values({ name, matriculeFiscal }).returning();
  await seedTenantChart(tx, tenant!.id);
  await seedTenantJournals(tx, tenant!.id);
  return tenant!;
}

export function authRepo(db: Db) {
  return {
    findUserByEmail: async (email: string) =>
      (await db.select().from(users).where(eq(users.email, email)).limit(1))[0],

    async createTenantWithOwner(input: {
      companyName: string;
      matriculeFiscal: string;
      email: string;
      fullName: string | null;
      passwordHash: string;
    }) {
      return db.transaction(async (tx) => {
        const tenant = await createTenant(tx, input.companyName, input.matriculeFiscal);
        const [user] = await tx
          .insert(users)
          .values({
            email: input.email,
            fullName: input.fullName,
            passwordHash: input.passwordHash,
          })
          .returning();
        await tx
          .insert(memberships)
          .values({ tenantId: tenant.id, userId: user!.id, role: 'owner' });
        return { tenant, user: user! };
      });
    },

    listMemberships: (userId: string) =>
      db
        .select({
          tenantId: memberships.tenantId,
          tenantName: tenants.name,
          role: memberships.role,
        })
        .from(memberships)
        .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
        .where(eq(memberships.userId, userId))
        .orderBy(asc(memberships.createdAt)),

    createSession: (id: string, userId: string, tenantId: string | null, expiresAt: Date) =>
      db.insert(sessions).values({ id, userId, tenantId, expiresAt }),

    deleteSession: (id: string) => db.delete(sessions).where(eq(sessions.id, id)),

    /**
     * Resolves a live session: with a company, the user's role in it (the membership must still
     * exist); without one (firm-only), only while the user still belongs to a firm.
     */
    async findSessionContext(id: string) {
      const [row] = await db
        .select({
          userId: sessions.userId,
          tenantId: sessions.tenantId,
          role: memberships.role,
          firmId: firmMembers.firmId,
        })
        .from(sessions)
        .leftJoin(
          memberships,
          and(eq(memberships.userId, sessions.userId), eq(memberships.tenantId, sessions.tenantId)),
        )
        .leftJoin(firmMembers, eq(firmMembers.userId, sessions.userId))
        .where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date())))
        .limit(1);
      if (!row) return undefined;
      if (row.tenantId) {
        return row.role
          ? { userId: row.userId, tenantId: row.tenantId, role: row.role as MemberRole }
          : undefined;
      }
      return row.firmId ? { userId: row.userId, tenantId: null, role: null } : undefined;
    },

    findMe: async (userId: string, tenantId: string | null) => {
      const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      const [tenant] = tenantId
        ? await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1)
        : [];
      return { user, tenant };
    },
  };
}
