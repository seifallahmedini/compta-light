import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  smallint,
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
import { partners } from './partners.js';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

export const documentKind = pgEnum('document_kind', [
  'receipt',
  'teif_purchase',
  'teif_sale',
  'rs_certificate',
  'bank_statement',
]);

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
    /** The month (YYYY-MM) an RS certificate or a bank statement is proof for; null otherwise. */
    month: text('month'),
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
    check(
      'documents_month_format',
      sql`${t.month} is null or ${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`,
    ),
    // Compared as text: a value added to the enum in the same migration cannot be used yet.
    check(
      'documents_month_for_proofs',
      sql`${t.month} is not null or ${t.kind}::text not in ('rs_certificate', 'bank_statement')`,
    ),
    index('documents_tenant_month').on(t.tenantId, t.month),
  ],
);

/**
 * A retenue à la source certificate confirmed by the owner: what a customer withheld from a
 * payment and certifies. Evidence only, it creates no journal entry (the withholding is already
 * on the sale). `entryId` is the sale the owner linked it to, if any.
 */
export const rsCertificates = pgTable(
  'rs_certificates',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'set null' }),
    payerName: text('payer_name').notNull(),
    payerMf: text('payer_mf'),
    month: text('month').notNull(),
    certificateDate: text('certificate_date'),
    reference: text('reference'),
    base: numeric('base', { precision: 18, scale: 3 }).notNull(),
    rateBp: smallint('rate_bp').notNull(),
    amount: numeric('amount', { precision: 18, scale: 3 }).notNull(),
    entryId: uuid('entry_id').references(() => journalEntries.id, { onDelete: 'set null' }),
    confirmedBy: uuid('confirmed_by').references(() => users.id),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('rs_certificates_document').on(t.documentId),
    index('rs_certificates_tenant_month').on(t.tenantId, t.month),
    check('rs_certificates_month_format', sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check('rs_certificates_positive', sql`${t.base} > 0 and ${t.amount} >= 0`),
  ],
);
