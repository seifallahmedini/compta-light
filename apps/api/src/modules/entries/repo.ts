import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Money, type Entry, type EntryInput, type EntrySummary } from '@compta/domain';
import type { Tx } from '../../db/withTenant.js';
import {
  accounts,
  entryLines,
  imports,
  journalEntries,
  journals,
  partners,
} from '../../db/schema/index.js';

const reversal = alias(journalEntries, 'reversal');
const original = alias(journalEntries, 'original');

/** "1190.000" with zero shown as null (a line is a debit or a credit). */
const side = (value: string) =>
  Money.fromString(value).isZero() ? null : Money.fromString(value).toString();

export interface EntryFilters {
  journalId?: string;
  from?: string;
  to?: string;
  accountId?: string;
  status?: 'draft' | 'posted';
  q?: string;
}

export function entriesRepo(tx: Tx) {
  const summaries = async (where: SQL | undefined, limit = 300): Promise<EntrySummary[]> => {
    const rows = await tx
      .select({
        id: journalEntries.id,
        journalId: journals.id,
        journalCode: journals.code,
        journalLabel: journals.label,
        number: journalEntries.number,
        date: journalEntries.entryDate,
        label: journalEntries.label,
        status: journalEntries.status,
        reversesEntryId: journalEntries.reversesEntryId,
        reversedById: reversal.id,
        totalDebit: sql<string>`coalesce((select sum(debit) from entry_lines l where l.entry_id = ${journalEntries.id}), 0)::numeric(18,3)::text`,
        totalCredit: sql<string>`coalesce((select sum(credit) from entry_lines l where l.entry_id = ${journalEntries.id}), 0)::numeric(18,3)::text`,
      })
      .from(journalEntries)
      .innerJoin(journals, eq(journals.id, journalEntries.journalId))
      .leftJoin(reversal, eq(reversal.reversesEntryId, journalEntries.id))
      .where(where)
      .orderBy(
        desc(journalEntries.entryDate),
        desc(journalEntries.sequence),
        desc(journalEntries.createdAt),
      )
      .limit(limit);
    return rows.map((r) => ({
      id: r.id,
      journal: { id: r.journalId, code: r.journalCode, label: r.journalLabel },
      number: r.number,
      date: r.date,
      label: r.label,
      status: r.status,
      reversesEntryId: r.reversesEntryId,
      reversedById: r.reversedById,
      totalDebit: r.totalDebit,
      totalCredit: r.totalCredit,
    }));
  };

  return {
    listJournals: () => tx.select().from(journals).orderBy(asc(journals.code)),

    findJournal: async (id: string) =>
      (await tx.select().from(journals).where(eq(journals.id, id)).limit(1))[0],

    list: (f: EntryFilters) => {
      const conditions: SQL[] = [];
      if (f.journalId) conditions.push(eq(journalEntries.journalId, f.journalId));
      if (f.from) conditions.push(gte(journalEntries.entryDate, f.from));
      if (f.to) conditions.push(lte(journalEntries.entryDate, f.to));
      if (f.status) conditions.push(eq(journalEntries.status, f.status));
      if (f.accountId) {
        conditions.push(
          inArray(
            journalEntries.id,
            tx
              .select({ id: entryLines.entryId })
              .from(entryLines)
              .where(eq(entryLines.accountId, f.accountId)),
          ),
        );
      }
      if (f.q) {
        const like = `%${f.q.replace(/[%_\\]/g, '\\$&')}%`;
        conditions.push(
          or(
            sql`unaccent(${journalEntries.label}) ilike unaccent(${like})`,
            ilike(journalEntries.number, like),
          )!,
        );
      }
      return summaries(conditions.length ? and(...conditions) : undefined);
    },

    findRaw: async (id: string) =>
      (await tx.select().from(journalEntries).where(eq(journalEntries.id, id)).limit(1))[0],

    rawLines: (entryId: string) =>
      tx
        .select()
        .from(entryLines)
        .where(eq(entryLines.entryId, entryId))
        .orderBy(asc(entryLines.position)),

    async get(id: string): Promise<Entry | undefined> {
      const [summary] = await summaries(eq(journalEntries.id, id), 1);
      if (!summary) return undefined;
      const [extra] = await tx
        .select({
          postedAt: journalEntries.postedAt,
          reversesNumber: original.number,
          reversedByNumber: reversal.number,
          sourceType: journalEntries.sourceType,
          importId: imports.id,
        })
        .from(journalEntries)
        .leftJoin(original, eq(original.id, journalEntries.reversesEntryId))
        .leftJoin(reversal, eq(reversal.reversesEntryId, journalEntries.id))
        .leftJoin(imports, eq(imports.entryId, journalEntries.id))
        .where(eq(journalEntries.id, id));
      const lines = await tx
        .select({
          id: entryLines.id,
          accountId: entryLines.accountId,
          accountCode: accounts.code,
          accountLabel: accounts.label,
          debit: entryLines.debit,
          credit: entryLines.credit,
          label: entryLines.label,
          partnerId: entryLines.partnerId,
          partnerName: partners.name,
          taxCode: entryLines.taxCode,
          taxBase: entryLines.taxBase,
        })
        .from(entryLines)
        .innerJoin(accounts, eq(accounts.id, entryLines.accountId))
        .leftJoin(partners, eq(partners.id, entryLines.partnerId))
        .where(eq(entryLines.entryId, id))
        .orderBy(asc(entryLines.position));
      return {
        ...summary,
        postedAt: extra?.postedAt ? extra.postedAt.toISOString() : null,
        reversesNumber: extra?.reversesNumber ?? null,
        reversedByNumber: extra?.reversedByNumber ?? null,
        sourceType: extra?.sourceType ?? null,
        importId: extra?.importId ?? null,
        lines: lines.map((l) => ({
          ...l,
          debit: side(l.debit),
          credit: side(l.credit),
          taxBase: l.taxBase === null ? null : Money.fromString(l.taxBase).toString(),
        })),
      };
    },

    async createDraft(
      tenantId: string,
      userId: string,
      input: EntryInput,
      extra: {
        reversesEntryId?: string;
        sourceType?: string;
        sourceRef?: string;
        sourceInput?: unknown;
      } = {},
    ) {
      const [entry] = await tx
        .insert(journalEntries)
        .values({
          tenantId,
          journalId: input.journalId,
          entryDate: input.date,
          label: input.label,
          createdBy: userId,
          reversesEntryId: extra.reversesEntryId ?? null,
          sourceType: extra.sourceType ?? null,
          sourceRef: extra.sourceRef ?? null,
          sourceInput: extra.sourceInput ?? null,
        })
        .returning({ id: journalEntries.id });
      await this.insertLines(tenantId, entry!.id, input.lines);
      return entry!.id;
    },

    async replaceDraft(tenantId: string, id: string, input: EntryInput) {
      await tx
        .update(journalEntries)
        .set({
          journalId: input.journalId,
          entryDate: input.date,
          label: input.label,
          // Edited by hand: the typed invoice no longer describes this entry.
          sourceInput: null,
        })
        .where(eq(journalEntries.id, id));
      await tx.delete(entryLines).where(eq(entryLines.entryId, id));
      await this.insertLines(tenantId, id, input.lines);
    },

    async insertLines(tenantId: string, entryId: string, lines: EntryInput['lines']) {
      if (lines.length === 0) return;
      await tx.insert(entryLines).values(
        lines.map((l, position) => ({
          tenantId,
          entryId,
          position,
          accountId: l.accountId,
          debit: l.debit ?? '0',
          credit: l.credit ?? '0',
          label: l.label ?? null,
          partnerId: l.partnerId ?? null,
          taxCode: l.taxCode ?? null,
          taxBase: l.taxBase ?? null,
        })),
      );
    },

    deleteDraft: (id: string) => tx.delete(journalEntries).where(eq(journalEntries.id, id)),
  };
}
