import { and, asc, eq, gt, lt, sql } from 'drizzle-orm';
import type { TaxSummary } from '@compta/domain';
import { journalEntries, journals, periods, taxSummaries } from '../../db/schema/index.js';
import { recordAudit } from '../../audit.js';
import type { Tx } from '../../db/withTenant.js';
import { conflict, notFound } from '../../errors.js';
import { deleteTaxSummary, saveTaxSummary } from '../tax/summary.js';

interface Ids {
  tenantId: string;
  userId: string;
}

const monthOf = (startDate: string) => startDate.slice(0, 7);

/** The period row, locked against concurrent posting until the transaction ends. */
async function periodForUpdate(tx: Tx, periodId: string) {
  const [p] = await tx.select().from(periods).where(eq(periods.id, periodId)).for('update');
  if (!p) throw notFound('Période');
  return p;
}

/**
 * Locks a month: no drafts may remain in it, earlier months with entries must be locked first
 * (the TVA credit carries forward in order), and the tax summary is stored as declared.
 */
export async function lockPeriod(tx: Tx, ids: Ids, periodId: string): Promise<TaxSummary> {
  const p = await periodForUpdate(tx, periodId);
  if (p.status === 'locked') throw conflict('PERIOD_ALREADY_LOCKED', 'Ce mois est déjà clôturé');

  // Months are declared in order: a later locked month already carried the TVA credit forward.
  const [later] = await tx
    .select({ startDate: periods.startDate })
    .from(periods)
    .where(and(gt(periods.startDate, p.startDate), eq(periods.status, 'locked')))
    .limit(1);
  if (later) {
    throw conflict(
      'LATER_PERIOD_LOCKED',
      'Un mois plus récent est déjà clôturé : les mois se clôturent dans l’ordre',
      { months: [monthOf(later.startDate)] },
    );
  }

  const drafts = await tx
    .select({
      id: journalEntries.id,
      date: journalEntries.entryDate,
      label: journalEntries.label,
      journal: journals.code,
    })
    .from(journalEntries)
    .innerJoin(journals, eq(journals.id, journalEntries.journalId))
    .where(
      and(
        eq(journalEntries.status, 'draft'),
        sql`${journalEntries.entryDate} between ${p.startDate} and ${p.endDate}`,
      ),
    )
    .orderBy(asc(journalEntries.entryDate));
  if (drafts.length) {
    throw conflict(
      'DRAFTS_IN_PERIOD',
      drafts.length === 1
        ? 'Un brouillon est daté de ce mois : comptabilisez-le ou supprimez-le avant de clôturer'
        : `${drafts.length} brouillons sont datés de ce mois : comptabilisez-les ou supprimez-les avant de clôturer`,
      { drafts },
    );
  }

  // Lock every earlier month (in date order): a post into one of them reads it FOR SHARE, so a
  // first entry in an empty earlier month and this lock can't both go through unseen.
  await tx
    .select({ id: periods.id })
    .from(periods)
    .where(lt(periods.startDate, p.startDate))
    .orderBy(asc(periods.startDate))
    .for('update');
  const earlier = await tx
    .select({ startDate: periods.startDate })
    .from(periods)
    .where(
      and(
        lt(periods.startDate, p.startDate),
        eq(periods.status, 'open'),
        sql`exists (select 1 from journal_entries e
          where e.entry_date between ${periods.startDate} and ${periods.endDate})`,
      ),
    )
    .orderBy(asc(periods.startDate));
  if (earlier.length) {
    const months = earlier.map((e) => monthOf(e.startDate));
    throw conflict(
      'EARLIER_PERIOD_OPEN',
      'Clôturez d’abord les mois précédents qui ont des écritures',
      { months },
    );
  }

  await tx
    .update(periods)
    .set({ status: 'locked', lockedAt: new Date(), lockedBy: ids.userId })
    .where(eq(periods.id, p.id));
  const summary = await saveTaxSummary(tx, ids, { id: p.id, month: monthOf(p.startDate) });
  await recordAudit(tx, {
    tenantId: ids.tenantId,
    userId: ids.userId,
    action: 'period.lock',
    targetType: 'period',
    targetId: p.id,
    details: {
      month: monthOf(p.startDate),
      tvaDue: summary.tva.due,
      tvaCredit: summary.tva.newCredit,
      withheld: summary.withholding.withheldTotal,
    },
  });
  return summary;
}

/**
 * Reopens a month (owner only, checked by the route). Later locked months depend on its credit,
 * so they must be reopened first. The stored summary is deleted; the audit event keeps what had
 * been declared and why the month was reopened.
 */
export async function unlockPeriod(
  tx: Tx,
  ids: Ids,
  periodId: string,
  reason: string,
): Promise<void> {
  const p = await periodForUpdate(tx, periodId);
  if (p.status !== 'locked') throw conflict('PERIOD_NOT_LOCKED', 'Ce mois n’est pas clôturé');

  const later = await tx
    .select({ startDate: periods.startDate })
    .from(periods)
    .where(and(gt(periods.startDate, p.startDate), eq(periods.status, 'locked')))
    .orderBy(asc(periods.startDate));
  if (later.length) {
    throw conflict(
      'LATER_PERIOD_LOCKED',
      'Rouvrez d’abord les mois suivants : ils reprennent le crédit de TVA de celui-ci',
      { months: later.map((l) => monthOf(l.startDate)) },
    );
  }

  const [stored] = await tx
    .select({ data: taxSummaries.data })
    .from(taxSummaries)
    .where(eq(taxSummaries.periodId, p.id));
  await tx
    .update(periods)
    .set({ status: 'open', lockedAt: null, lockedBy: null })
    .where(eq(periods.id, p.id));
  await deleteTaxSummary(tx, p.id);
  await recordAudit(tx, {
    tenantId: ids.tenantId,
    userId: ids.userId,
    action: 'period.unlock',
    targetType: 'period',
    targetId: p.id,
    details: {
      month: monthOf(p.startDate),
      reason,
      lockedAt: p.lockedAt?.toISOString() ?? null,
      declared: stored
        ? {
            tvaDue: stored.data.tva.due,
            tvaCredit: stored.data.tva.newCredit,
            withheld: stored.data.withholding.withheldTotal,
          }
        : null,
    },
  });
}
