import { sql } from 'drizzle-orm';
import {
  customType,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenants, users } from './core.js';
import { journalEntries } from './ledger.js';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

export const importKind = pgEnum('import_kind', ['teif', 'bank']);

/**
 * Every imported file, kept as received (the TEIF file is the legal invoice). The draft it
 * produced is linked; deleting that draft frees the file and the invoice for a new import.
 */
export const imports = pgTable(
  'imports',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    kind: importKind('kind').notNull(),
    fileHash: text('file_hash').notNull(),
    originalName: text('original_name').notNull(),
    content: bytea('content').notNull(),
    /** TEIF: the supplier's matricule fiscal and invoice number, for duplicate detection. */
    partnerMf: text('partner_mf'),
    /** The partner's name as written on the document (shown before the partner exists). */
    partnerName: text('partner_name'),
    documentNumber: text('document_number'),
    entryId: uuid('entry_id').references(() => journalEntries.id, { onDelete: 'set null' }),
    /** Bank statements: when the lines were added (TEIF imports use entry_id instead). */
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    review: jsonb('review').$type<string[]>().notNull().default([]),
    /** Bank statements: account, period and balances, for continuity between statements. */
    details: jsonb('details').$type<Record<string, string | null>>(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('imports_tenant_hash').on(t.tenantId, t.fileHash),
    index('imports_tenant_document').on(t.tenantId, t.partnerMf, t.documentNumber),
  ],
);
