import type { Tx } from '../db/withTenant.js';
import { journals } from '../db/schema/index.js';

export const DEFAULT_JOURNALS = [
  { code: 'VT', label: 'Ventes', type: 'sales' },
  { code: 'AC', label: 'Achats', type: 'purchases' },
  { code: 'BQ', label: 'Banque', type: 'bank' },
  { code: 'CA', label: 'Caisse', type: 'cash' },
  { code: 'OD', label: 'Opérations diverses', type: 'general' },
] as const;

export async function seedTenantJournals(tx: Tx, tenantId: string): Promise<void> {
  await tx.insert(journals).values(DEFAULT_JOURNALS.map((j) => ({ ...j, tenantId })));
}
