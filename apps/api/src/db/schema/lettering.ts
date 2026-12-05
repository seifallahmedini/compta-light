import { sql } from 'drizzle-orm';
import { pgTable, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { tenants, users } from './core.js';
import { entryLines } from './ledger.js';

/**
 * Lettrage: posted lines of a customer or supplier account that settle each other (an
 * invoice and its payment). Kept beside the lines, which stay immutable once posted.
 */
export const letterings = pgTable('letterings', {
  id: uuid('id')
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const letteringLines = pgTable(
  'lettering_lines',
  {
    letteringId: uuid('lettering_id')
      .notNull()
      .references(() => letterings.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    entryLineId: uuid('entry_line_id')
      .notNull()
      .references(() => entryLines.id),
  },
  (t) => [uniqueIndex('lettering_lines_line').on(t.entryLineId)],
);
