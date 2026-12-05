import { sql } from 'drizzle-orm';
import {
  date,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  type AnyPgColumn,
  jsonb,
} from 'drizzle-orm/pg-core';
import { accounts } from './accounts.js';
import { tenants, users } from './core.js';
import { fiscalYears } from './periods.js';

export const journalType = pgEnum('journal_type', [
  'sales',
  'purchases',
  'bank',
  'cash',
  'general',
]);
export const entryStatus = pgEnum('entry_status', ['draft', 'posted']);

export const journals = pgTable(
  'journals',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    label: text('label').notNull(),
    type: journalType('type').notNull(),
  },
  (t) => [unique('journals_tenant_code').on(t.tenantId, t.code)],
);

/** Money columns are numeric(18,3): read back as strings, converted with Money at the boundary. */
const money = (name: string) => numeric(name, { precision: 18, scale: 3 });

export const journalEntries = pgTable(
  'journal_entries',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    journalId: uuid('journal_id')
      .notNull()
      .references(() => journals.id),
    fiscalYearId: uuid('fiscal_year_id').references(() => fiscalYears.id),
    number: text('number'),
    sequence: integer('sequence'),
    entryDate: date('entry_date').notNull(),
    label: text('label').notNull(),
    status: entryStatus('status').notNull().default('draft'),
    reversesEntryId: uuid('reverses_entry_id').references((): AnyPgColumn => journalEntries.id),
    sourceType: text('source_type'),
    sourceRef: text('source_ref'),
    /** What was typed in quick entry (or read from a TEIF file), to show the invoice again. */
    sourceInput: jsonb('source_input'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by').references(() => users.id),
  },
  (t) => [
    unique('journal_entries_number').on(t.tenantId, t.journalId, t.fiscalYearId, t.sequence),
    unique('journal_entries_reverses').on(t.reversesEntryId),
    index('journal_entries_date').on(t.tenantId, t.entryDate),
  ],
);

export const entryLines = pgTable(
  'entry_lines',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    entryId: uuid('entry_id')
      .notNull()
      .references(() => journalEntries.id, { onDelete: 'cascade' }),
    position: smallint('position').notNull(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id),
    debit: money('debit').notNull().default('0'),
    credit: money('credit').notNull().default('0'),
    label: text('label'),
    partnerId: uuid('partner_id'),
    taxCode: text('tax_code'),
    taxBase: money('tax_base'),
  },
  (t) => [
    index('entry_lines_entry').on(t.entryId),
    index('entry_lines_account').on(t.tenantId, t.accountId),
  ],
);

/** Gap-free numbering per journal and fiscal year: the row is locked while an entry is posted. */
export const journalSequences = pgTable(
  'journal_sequences',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    journalId: uuid('journal_id')
      .notNull()
      .references(() => journals.id),
    fiscalYearId: uuid('fiscal_year_id')
      .notNull()
      .references(() => fiscalYears.id),
    lastSequence: integer('last_sequence').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.journalId, t.fiscalYearId] })],
);
