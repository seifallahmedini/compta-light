import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type { SystemAccountRole } from '@compta/domain';
import { tenants } from './core.js';

/** The company's chart of accounts (SCE / NC 01). Only postable (leaf) accounts take entry lines. */
export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    label: text('label').notNull(),
    parentId: uuid('parent_id').references((): AnyPgColumn => accounts.id),
    isPostable: boolean('is_postable').notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('accounts_tenant_code').on(t.tenantId, t.code),
    index('accounts_parent').on(t.parentId),
  ],
);

/** Which account each system role posts to, per company. */
export const systemAccounts = pgTable(
  'system_accounts',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    role: text('role').$type<SystemAccountRole>().notNull(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.role] })],
);
