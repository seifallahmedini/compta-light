import { date, integer, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';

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
