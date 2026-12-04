import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { SystemAccountRole } from '@compta/domain';
import type { Tx } from '../../db/withTenant.js';
import { accounts, entryLines, systemAccounts } from '../../db/schema/index.js';

export function accountsRepo(tx: Tx) {
  return {
    /** All accounts with their system role (if any), in code order. */
    list: () =>
      tx
        .select({
          id: accounts.id,
          code: accounts.code,
          label: accounts.label,
          parentId: accounts.parentId,
          isPostable: accounts.isPostable,
          isArchived: sql<boolean>`${accounts.archivedAt} is not null`,
          role: systemAccounts.role,
        })
        .from(accounts)
        .leftJoin(systemAccounts, eq(systemAccounts.accountId, accounts.id))
        .orderBy(asc(accounts.code)),

    findById: async (id: string) =>
      (await tx.select().from(accounts).where(eq(accounts.id, id)).limit(1))[0],

    roleOf: async (accountId: string) =>
      (
        await tx
          .select({ role: systemAccounts.role })
          .from(systemAccounts)
          .where(eq(systemAccounts.accountId, accountId))
          .limit(1)
      )[0]?.role,

    hasActiveChildren: async (id: string) =>
      (
        await tx
          .select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.parentId, id), isNull(accounts.archivedAt)))
          .limit(1)
      ).length > 0,

    hasLines: async (id: string) =>
      (
        await tx
          .select({ id: entryLines.id })
          .from(entryLines)
          .where(eq(entryLines.accountId, id))
          .limit(1)
      ).length > 0,

    insert: async (values: { tenantId: string; code: string; label: string; parentId: string }) =>
      (
        await tx
          .insert(accounts)
          .values({ ...values, isPostable: true })
          .returning()
      )[0]!,

    setPostable: (id: string, isPostable: boolean) =>
      tx.update(accounts).set({ isPostable }).where(eq(accounts.id, id)),

    update: (id: string, values: { label?: string; archivedAt?: Date | null }) =>
      tx.update(accounts).set(values).where(eq(accounts.id, id)),

    listSystemAccounts: () =>
      tx
        .select({
          role: systemAccounts.role,
          accountId: accounts.id,
          code: accounts.code,
          label: accounts.label,
        })
        .from(systemAccounts)
        .innerJoin(accounts, eq(accounts.id, systemAccounts.accountId))
        .orderBy(asc(systemAccounts.role)),

    setSystemAccount: (role: SystemAccountRole, accountId: string) =>
      tx.update(systemAccounts).set({ accountId }).where(eq(systemAccounts.role, role)),
  };
}
