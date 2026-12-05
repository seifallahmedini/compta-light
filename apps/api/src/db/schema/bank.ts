import { sql } from 'drizzle-orm';
import {
  char,
  date,
  index,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { accounts } from './accounts.js';
import { tenants } from './core.js';
import { imports } from './imports.js';
import { journalEntries } from './ledger.js';

/** A bank account of the company, tied to its ledger account (class 5) and recognised by IBAN. */
export const bankAccounts = pgTable(
  'bank_accounts',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id),
    name: text('name').notNull(),
    bank: text('bank').notNull(),
    iban: text('iban'),
    accountNumber: text('account_number'),
    /** ISO 4217; statement amounts are in this currency. */
    currency: char('currency', { length: 3 }).notNull().default('TND'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('bank_accounts_tenant_iban').on(t.tenantId, t.iban)],
);

export const bankLineStatus = pgEnum('bank_line_status', ['unmatched', 'matched', 'ignored']);

/** One operation of a bank statement, in the account's currency (positive = money in). */
export const bankLines = pgTable(
  'bank_lines',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    bankAccountId: uuid('bank_account_id')
      .notNull()
      .references(() => bankAccounts.id, { onDelete: 'cascade' }),
    importId: uuid('import_id').references(() => imports.id),
    date: date('date').notNull(),
    valueDate: date('value_date'),
    label: text('label').notNull(),
    reference: text('reference'),
    amount: numeric('amount', { precision: 18, scale: 3 }).notNull(),
    /** Identifies the operation across overlapping statements. */
    dedupeKey: text('dedupe_key').notNull(),
    status: bankLineStatus('status').notNull().default('unmatched'),
    /** Foreign-currency accounts: the dinar value booked, and the rate used (TND per unit). */
    amountTnd: numeric('amount_tnd', { precision: 18, scale: 3 }),
    rate: numeric('rate', { precision: 14, scale: 6 }),
    entryId: uuid('entry_id').references(() => journalEntries.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('bank_lines_dedupe').on(t.bankAccountId, t.dedupeKey),
    index('bank_lines_account_date').on(t.bankAccountId, t.date),
  ],
);
