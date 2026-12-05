import { monthlyPeriods } from '@compta/domain';
import type { Db } from '../../db/client.js';
import { fiscalYears, periods } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';

/** Opens a calendar fiscal year with its twelve monthly periods; returns the fiscal year id. */
export async function openFiscalYear(tx: Tx | Db, tenantId: string, year: number) {
  const bounds = monthlyPeriods(year);
  const [fy] = await tx
    .insert(fiscalYears)
    .values({ tenantId, year, startDate: bounds[0]!.startDate, endDate: bounds[11]!.endDate })
    .returning();
  await tx.insert(periods).values(bounds.map((b) => ({ tenantId, fiscalYearId: fy!.id, ...b })));
  return fy!.id;
}
