import { sql } from 'drizzle-orm';
import { TAX_RATES } from '@compta/domain';
import type { Db } from '../db/client.js';
import { taxRates } from '../db/schema/index.js';

/**
 * Upserts the reference rates. Runs after every migration, so a rate added to TAX_RATES
 * reaches every environment; an existing version's label or end date can be corrected.
 */
export async function seedTaxRates(db: Db): Promise<void> {
  await db
    .insert(taxRates)
    .values(TAX_RATES)
    .onConflictDoUpdate({
      target: [taxRates.code, taxRates.validFrom],
      set: {
        kind: sql`excluded.kind`,
        rateBp: sql`excluded.rate_bp`,
        label: sql`excluded.label`,
        base: sql`excluded.base`,
        validTo: sql`excluded.valid_to`,
      },
    });
}
