import { sql } from 'drizzle-orm';
import {
  date,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { TaxSummary } from '@compta/domain';
import { tenants, users } from './core.js';
import { periods } from './periods.js';

/** Global reference data (not per company): every rate version with its validity window. */
export const taxRates = pgTable(
  'tax_rates',
  {
    code: text('code').notNull(),
    kind: text('kind', { enum: ['TVA', 'RS'] }).notNull(),
    rateBp: integer('rate_bp').notNull(),
    label: text('label').notNull(),
    base: text('base', { enum: ['HT', 'TTC'] }).notNull(),
    validFrom: date('valid_from').notNull(),
    validTo: date('valid_to'),
  },
  (t) => [primaryKey({ columns: [t.code, t.validFrom] })],
);

/**
 * The TVA / RS summary of a month as it stood when the month was locked: what was declared.
 * Never updated; deleted only when the owner unlocks the month. The next month reads its
 * `newCredit` as the credit carried forward.
 */
export const taxSummaries = pgTable(
  'tax_summaries',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    periodId: uuid('period_id')
      .notNull()
      .references(() => periods.id, { onDelete: 'cascade' }),
    /** YYYY-MM */
    month: text('month').notNull(),
    data: jsonb('data').$type<TaxSummary>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id),
  },
  (t) => [
    unique('tax_summaries_period').on(t.periodId),
    unique('tax_summaries_month').on(t.tenantId, t.month),
  ],
);
