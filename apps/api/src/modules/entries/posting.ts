import { and, desc, eq, gt, gte, lte, sql } from 'drizzle-orm';
import { AppError, conflict } from '../../errors.js';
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
      startDate: periods.startDate,
      fiscalYearId: periods.fiscalYearId,
      year: fiscalYears.year,
    })
    .from(periods)
    .innerJoin(fiscalYears, eq(fiscalYears.id, periods.fiscalYearId))
    .where(and(lte(periods.startDate, isoDate), gte(periods.endDate, isoDate)))
    .limit(1);
  return row;
}

const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];
const monthName = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

/**
 * Checks that entries can be dated `isoDate`: a fiscal year covers it, its month is open, and no
 * later month is locked. A locked month has declared its TVA and carried the credit forward, so an
 * entry in an earlier open month would never reach a declaration.
 */
export async function assertWritableDate(tx: Tx, isoDate: string) {
  const period = await periodOf(tx, isoDate);
  if (!period) {
    throw new AppError(
      422,
      'NO_PERIOD',
      `Aucun exercice ouvert ne couvre le ${isoDate.split('-').reverse().join('/')}`,
    );
  }
  if (period.status === 'locked') {
    throw conflict(
      'PERIOD_LOCKED',
      'Cette période est clôturée : choisissez une date dans une période ouverte',
    );
  }
  const [later] = await tx
    .select({ startDate: periods.startDate })
    .from(periods)
    .where(and(gt(periods.startDate, period.startDate), eq(periods.status, 'locked')))
    .orderBy(desc(periods.startDate))
    .limit(1);
  if (later) {
    throw conflict(
      'LATER_PERIOD_LOCKED',
      `${monthName(later.startDate).replace(/^./, (c) => c.toUpperCase())} est déjà clôturé et son crédit de TVA reporté : datez l’écriture après, ou rouvrez d’abord les mois clôturés`,
      { month: later.startDate.slice(0, 7) },
    );
  }
  return period;
}

/** Whether entries can be dated `isoDate` (see assertWritableDate). */
export async function isWritableDate(tx: Tx, isoDate: string): Promise<boolean> {
  try {
    await assertWritableDate(tx, isoDate);
    return true;
  } catch (e) {
    if (e instanceof AppError) return false;
    throw e;
  }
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
  const period = await assertWritableDate(tx, entry.entryDate);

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
