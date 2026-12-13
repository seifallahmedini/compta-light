import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { accounts } from './accounts.js';
import { tenants } from './core.js';

export const partnerKind = pgEnum('partner_kind', ['client', 'supplier', 'both']);

/** Customers and suppliers. The matricule fiscal is stored canonical (no separators). */
export const partners = pgTable(
  'partners',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    kind: partnerKind('kind').notNull(),
    name: text('name').notNull(),
    matriculeFiscal: text('matricule_fiscal'),
    address: text('address'),
    rsCode: text('rs_code'),
    /** Usual expense (or revenue) account for this partner's invoice lines. */
    defaultAccountId: uuid('default_account_id').references(() => accounts.id),
    /** Usual TVA code on this partner's invoices (e.g. TVA19), learnt from confirmed documents. */
    defaultTaxCode: text('default_tax_code'),
    isArchived: boolean('is_archived').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('partners_tenant_mf')
      .on(t.tenantId, t.matriculeFiscal)
      .where(sql`${t.matriculeFiscal} is not null`),
    index('partners_tenant_name').on(t.tenantId, t.name),
  ],
);
