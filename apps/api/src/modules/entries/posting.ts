import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { recordAudit } from '../../audit.js';
import type { Tx } from '../../db/withTenant.js';
import {
  fiscalYears,
  journalEntries,
  journals,
  journalSequences,
  periods,
} from '../../db/schema/index.js';

/** The period (and its fiscal year) that contains an ISO date, if any. */
export async function periodOf(tx: Tx, isoDate: string) {
  const [row] = await tx
    .select({
      periodId: periods.id,
      status: periods.status,
      fiscalYearId: periods.fiscalYearId,
      year: fiscalYears.year,
    })
    .from(periods)
    .innerJoin(fiscalYears, eq(fiscalYears.id, periods.fiscalYearId))
    .where(and(lte(periods.startDate, isoDate), gte(periods.endDate, isoDate)))
    .limit(1);
  return row;
}

/**
 * Posts a draft: takes the next number of its journal for the fiscal year (the sequence row is
 * locked until commit, so concurrent posts queue and numbers have no gaps) and marks it posted.
 * The database re-checks balance, period and immutability.
 */
export async function postEntry(tx: Tx, entryId: string, userId: string): Promise<string> {
  const [entry] = await tx
    .select({
      tenantId: journalEntries.tenantId,
      journalId: journalEntries.journalId,
      entryDate: journalEntries.entryDate,
      label: journalEntries.label,
      sourceType: journalEntries.sourceType,
      reversesEntryId: journalEntries.reversesEntryId,
      journalCode: journals.code,
    })
    .from(journalEntries)
    .innerJoin(journals, eq(journals.id, journalEntries.journalId))
    .where(eq(journalEntries.id, entryId))
    .limit(1);
  if (!entry) throw new Error('Entry not found');
  const period = await periodOf(tx, entry.entryDate);
  if (!period) throw new Error('No fiscal period for this date');

  await tx
    .insert(journalSequences)
    .values({
      tenantId: entry.tenantId,
      journalId: entry.journalId,
      fiscalYearId: period.fiscalYearId,
    })
    .onConflictDoNothing();
  const [seq] = await tx
    .update(journalSequences)
    .set({ lastSequence: sql`${journalSequences.lastSequence} + 1` })
    .where(
      and(
        eq(journalSequences.journalId, entry.journalId),
        eq(journalSequences.fiscalYearId, period.fiscalYearId),
      ),
    )
    .returning({ sequence: journalSequences.lastSequence });
  const sequence = seq!.sequence;
  const number = `${entry.journalCode}-${period.year}-${String(sequence).padStart(4, '0')}`;

  await tx
    .update(journalEntries)
    .set({
      status: 'posted',
      fiscalYearId: period.fiscalYearId,
      sequence,
      number,
      postedAt: new Date(),
      postedBy: userId,
    })
    .where(eq(journalEntries.id, entryId));

  let reversed: string | null = null;
  if (entry.reversesEntryId) {
    const [r] = await tx
      .select({ number: journalEntries.number })
      .from(journalEntries)
      .where(eq(journalEntries.id, entry.reversesEntryId));
    reversed = r?.number ?? null;
  }
  await recordAudit(tx, {
    tenantId: entry.tenantId,
    userId,
    action: entry.reversesEntryId ? 'entry.reverse' : 'entry.post',
    targetType: 'entry',
    targetId: entryId,
    details: {
      number,
      date: entry.entryDate,
      journal: entry.journalCode,
      label: entry.label,
      source: entry.sourceType,
      ...(entry.reversesEntryId
        ? { reversedId: entry.reversesEntryId, reversedNumber: reversed }
        : {}),
    },
  });
  return number;
}
