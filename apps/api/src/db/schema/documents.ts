import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { DocumentSuggestions } from '@compta/domain';
import { tenants, users } from './core.js';
import { journalEntries } from './ledger.js';
import { bankLines } from './bank.js';
import { imports } from './imports.js';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

export const documentKind = pgEnum('document_kind', ['receipt', 'teif_purchase', 'teif_sale']);

/**
 * Receipts and invoices dropped by the owner, kept as received. A document justifies at most
 * one entry or one bank line; its status is derived (discarded, linked, else inbox), so deleting
 * the draft it justified sends it back to the inbox by itself.
 */
export const documents = pgTable(
  'documents',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    kind: documentKind('kind').notNull(),
    originalName: text('original_name').notNull(),
    mime: text('mime').notNull(),
    size: integer('size').notNull(),
    fileHash: text('file_hash').notNull(),
    content: bytea('content').notNull(),
    suggestions: jsonb('suggestions').$type<DocumentSuggestions>().notNull().default({}),
    /** El Fatoora files also go through the import flow; this is that import. */
    importId: uuid('import_id').references(() => imports.id, { onDelete: 'set null' }),
    entryId: uuid('entry_id').references(() => journalEntries.id, { onDelete: 'set null' }),
    bankLineId: uuid('bank_line_id').references(() => bankLines.id, { onDelete: 'set null' }),
    discardedAt: timestamp('discarded_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('documents_tenant_hash').on(t.tenantId, t.fileHash),
    index('documents_tenant_entry').on(t.tenantId, t.entryId),
    index('documents_tenant_bank_line').on(t.tenantId, t.bankLineId),
    check('documents_one_target', sql`${t.entryId} is null or ${t.bankLineId} is null`),
  ],
);
