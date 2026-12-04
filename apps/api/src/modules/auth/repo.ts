import { and, asc, eq, gt } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { memberships, sessions, tenants, users } from '../../db/schema/index.js';
import type { MemberRole } from '@compta/domain';
import { seedTenantChart } from '../../seed/chart.js';
import { seedTenantJournals } from '../../seed/journals.js';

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
        const [tenant] = await tx
          .insert(tenants)
          .values({ name: input.companyName, matriculeFiscal: input.matriculeFiscal })
          .returning();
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
          .values({ tenantId: tenant!.id, userId: user!.id, role: 'owner' });
        await seedTenantChart(tx, tenant!.id);
        await seedTenantJournals(tx, tenant!.id);
        return { tenant: tenant!, user: user! };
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

    createSession: (id: string, userId: string, tenantId: string, expiresAt: Date) =>
      db.insert(sessions).values({ id, userId, tenantId, expiresAt }),

    deleteSession: (id: string) => db.delete(sessions).where(eq(sessions.id, id)),

    /** Resolves a live session with the user's role in the session's tenant. */
    async findSessionContext(id: string) {
      const [row] = await db
        .select({
          userId: sessions.userId,
          tenantId: sessions.tenantId,
          role: memberships.role,
        })
        .from(sessions)
        .innerJoin(
          memberships,
          and(eq(memberships.userId, sessions.userId), eq(memberships.tenantId, sessions.tenantId)),
        )
        .where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date())))
        .limit(1);
      return row as { userId: string; tenantId: string; role: MemberRole } | undefined;
    },

    findMe: async (userId: string, tenantId: string) => {
      const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
      return { user, tenant };
    },
  };
}
