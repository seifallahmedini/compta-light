import { inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  InvoiceViewSchema,
  EntryInputSchema,
  EntrySchema,
  EntrySummarySchema,
  JournalSchema,
  Money,
  ReverseInputSchema,
  isValidIsoDate,
  reverseLines,
  validateEntry,
  type EntryInput,
} from '@compta/domain';
import { accounts, partners } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { pgErrorCode, UNIQUE_VIOLATION } from '../../db/pgError.js';
import { AppError, conflict, notFound } from '../../errors.js';
import { auth, requireAuth } from '../auth/session.js';
import { assertWritableDate, periodOf, postEntry } from './posting.js';
import { recordAudit } from '../../audit.js';
import { entryInvoice } from './invoice.js';
import { entriesRepo } from './repo.js';

const IdParams = z.object({ id: z.string().uuid() });
const ListQuery = z.object({
  journalId: z.string().uuid().optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  accountId: z.string().uuid().optional(),
  status: z.enum(['draft', 'posted']).optional(),
  q: z.string().trim().max(100).optional(),
});

/** Structural checks for a draft: real date, an existing journal, no line on both sides or negative. */
export async function checkDraft(tx: Tx, input: EntryInput) {
  if (!isValidIsoDate(input.date)) throw new AppError(400, 'INVALID_DATE', 'Date invalide');
  if (!(await entriesRepo(tx).findJournal(input.journalId))) throw notFound('Journal');
  input.lines.forEach((l, i) => {
    const debit = l.debit ? Money.fromString(l.debit) : Money.zero();
    const credit = l.credit ? Money.fromString(l.credit) : Money.zero();
    if (debit.isPositive() && credit.isPositive()) {
      throw new AppError(
        400,
        'LINE_BOTH_SIDES',
        `Ligne ${i + 1} : un montant au débit ou au crédit, pas les deux`,
      );
    }
    if (!debit.isPositive() && !credit.isPositive()) {
      throw new AppError(400, 'LINE_AMOUNT', `Ligne ${i + 1} : saisissez un montant`);
    }
  });
  // The database refuses a non-postable account: say which line, rather than a 500.
  const accountIds = [...new Set(input.lines.map((l) => l.accountId))];
  if (accountIds.length) {
    const found = await tx
      .select({ id: accounts.id, code: accounts.code, isPostable: accounts.isPostable })
      .from(accounts)
      .where(inArray(accounts.id, accountIds));
    input.lines.forEach((l, i) => {
      const a = found.find((f) => f.id === l.accountId);
      if (!a) throw notFound('Compte');
      if (!a.isPostable) {
        throw new AppError(
          400,
          'ACCOUNT_NOT_POSTABLE',
          `Ligne ${i + 1} : le compte ${a.code} est un compte de regroupement, choisissez un sous-compte`,
        );
      }
    });
  }
  // The foreign key alone would accept another company's partner: check it under RLS.
  const partnerIds = [
    ...new Set(input.lines.map((l) => l.partnerId).filter((p): p is string => Boolean(p))),
  ];
  if (partnerIds.length) {
    const found = await tx
      .select({ id: partners.id })
      .from(partners)
      .where(inArray(partners.id, partnerIds));
    if (found.length !== partnerIds.length) throw notFound('Tiers');
  }
  await assertWritableDate(tx, input.date);
}

/** Full validation before posting, with every error at once. */
async function validateForPosting(tx: Tx, entryId: string) {
  const repo = entriesRepo(tx);
  const entry = await repo.findRaw(entryId);
  if (!entry) throw notFound('Écriture');
  if (entry.status === 'posted')
    throw conflict('ENTRY_POSTED', 'Cette écriture est déjà comptabilisée');
  const lines = await repo.rawLines(entryId);
  const accountRows = lines.length
    ? await tx
        .select()
        .from(accounts)
        .where(
          inArray(
            accounts.id,
            lines.map((l) => l.accountId),
          ),
        )
    : [];
  const period = await periodOf(tx, entry.entryDate);
  const errors = validateEntry(
    {
      date: entry.entryDate,
      label: entry.label,
      lines: lines.map((l) => ({
        accountId: l.accountId,
        debit: Money.fromString(l.debit),
        credit: Money.fromString(l.credit),
      })),
    },
    {
      account: (id) => {
        const a = accountRows.find((r) => r.id === id);
        return a && { code: a.code, isPostable: a.isPostable, isArchived: a.archivedAt !== null };
      },
      periodStatus: () => period?.status ?? null,
    },
  );
  if (errors.length) {
    throw new AppError(422, 'ENTRY_INVALID', 'L’écriture ne peut pas être comptabilisée', {
      errors,
    });
  }
}

export async function entriesRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);

  app.get('/journals', { schema: { response: { 200: z.array(JournalSchema) } } }, async (request) =>
    request.tenantTx((tx) => entriesRepo(tx).listJournals()),
  );

  app.get(
    '/entries',
    { schema: { querystring: ListQuery, response: { 200: z.array(EntrySummarySchema) } } },
    async (request) => request.tenantTx((tx) => entriesRepo(tx).list(request.query)),
  );

  app.get(
    '/entries/:id',
    { schema: { params: IdParams, response: { 200: EntrySchema } } },
    async (request) => {
      const entry = await request.tenantTx((tx) => entriesRepo(tx).get(request.params.id));
      if (!entry) throw notFound('Écriture');
      return entry;
    },
  );

  app.get(
    '/entries/:id/invoice',
    {
      schema: {
        params: IdParams,
        response: {
          200: z.object({
            view: InvoiceViewSchema,
            source: z.enum(['teif', 'quick', 'reduced']),
          }),
        },
      },
    },
    async (request) => {
      const invoice = await request.tenantTx((tx) => entryInvoice(tx, request.params.id));
      if (!invoice) throw notFound('Facture');
      return invoice;
    },
  );

  app.post(
    '/entries',
    { schema: { body: EntryInputSchema, response: { 201: EntrySchema } } },
    async (request, reply) => {
      const { tenantId, userId } = auth(request);
      const entry = await request.tenantTx(async (tx) => {
        await checkDraft(tx, request.body);
        const id = await entriesRepo(tx).createDraft(tenantId, userId, request.body);
        return entriesRepo(tx).get(id);
      });
      return reply.status(201).send(entry!);
    },
  );

  app.put(
    '/entries/:id',
    { schema: { params: IdParams, body: EntryInputSchema, response: { 200: EntrySchema } } },
    async (request) => {
      const { tenantId } = auth(request);
      const entry = await request.tenantTx(async (tx) => {
        const repo = entriesRepo(tx);
        const current = await repo.findRaw(request.params.id);
        if (!current) throw notFound('Écriture');
        if (current.status === 'posted') {
          throw conflict(
            'ENTRY_POSTED',
            'Une écriture comptabilisée ne se modifie pas : extournez-la',
          );
        }
        await checkDraft(tx, request.body);
        await repo.replaceDraft(tenantId, current.id, request.body);
        return repo.get(current.id);
      });
      return entry!;
    },
  );

  app.delete('/entries/:id', { schema: { params: IdParams } }, async (request, reply) => {
    await request.tenantTx(async (tx) => {
      const repo = entriesRepo(tx);
      const current = await repo.findRaw(request.params.id);
      if (!current) throw notFound('Écriture');
      if (current.status === 'posted') {
        throw conflict(
          'ENTRY_POSTED',
          'Une écriture comptabilisée ne se supprime pas : extournez-la',
        );
      }
      await repo.deleteDraft(current.id);
      const { tenantId, userId } = auth(request);
      await recordAudit(tx, {
        tenantId,
        userId,
        action: 'entry.delete',
        targetType: 'entry',
        targetId: current.id,
        details: { date: current.entryDate, label: current.label },
      });
    });
    return reply.status(204).send();
  });

  app.post(
    '/entries/:id/post',
    { schema: { params: IdParams, response: { 200: EntrySchema } } },
    async (request) => {
      const { userId } = auth(request);
      const entry = await request.tenantTx(async (tx) => {
        await validateForPosting(tx, request.params.id);
        await postEntry(tx, request.params.id, userId);
        return entriesRepo(tx).get(request.params.id);
      });
      return entry!;
    },
  );

  app.post(
    '/entries/:id/reverse',
    { schema: { params: IdParams, body: ReverseInputSchema, response: { 201: EntrySchema } } },
    async (request, reply) => {
      const { tenantId, userId } = auth(request);
      const entry = await request.tenantTx(async (tx) => {
        const repo = entriesRepo(tx);
        const original = await repo.get(request.params.id);
        if (!original) throw notFound('Écriture');
        if (original.status !== 'posted') {
          throw conflict(
            'ENTRY_NOT_POSTED',
            'Seule une écriture comptabilisée s’extourne ; un brouillon se supprime',
          );
        }
        if (original.reversedById) {
          throw conflict(
            'ALREADY_REVERSED',
            `Cette écriture a déjà été extournée (${original.reversedByNumber})`,
          );
        }
        if (original.reversesEntryId) {
          throw conflict(
            'IS_REVERSAL',
            'Une extourne ne s’extourne pas : saisissez une nouvelle écriture',
          );
        }
        // Bank bookings and settled invoices are undone from the bank screen, which also
        // reopens the operation and the lettering; a plain reversal would leave them stale.
        if (original.sourceType === 'bank') {
          throw conflict(
            'BANK_MATCHED',
            'Cette écriture vient d’un rapprochement bancaire : utilisez « Annuler le rapprochement » dans Banque, qui l’extourne et rouvre l’opération',
          );
        }
        const settledBy = await tx.execute(sql`
          select distinct e2.number from lettering_lines ll
          join entry_lines l on l.id = ll.entry_line_id and l.entry_id = ${original.id}
          join lettering_lines ll2 on ll2.lettering_id = ll.lettering_id
          join entry_lines l2 on l2.id = ll2.entry_line_id and l2.entry_id <> ${original.id}
          join journal_entries e2 on e2.id = l2.entry_id`);
        if (settledBy.rows.length) {
          const numbers = (settledBy.rows as { number: string }[]).map((r) => r.number).join(', ');
          throw conflict(
            'LETTERED',
            `Cette facture est réglée par ${numbers} : annulez d’abord ce rapprochement dans Banque`,
            { settledBy: numbers },
          );
        }
        const lines = reverseLines(
          original.lines.map((l) => ({
            accountId: l.accountId,
            debit: l.debit,
            credit: l.credit,
            label: l.label,
            partnerId: l.partnerId,
            taxCode: l.taxCode,
            taxBase: l.taxBase,
          })),
        );
        let id: string;
        try {
          id = await repo.createDraft(
            tenantId,
            userId,
            {
              journalId: original.journal.id,
              date: request.body.date,
              label: `Extourne de ${original.number} : ${original.label}`,
              lines,
            },
            { reversesEntryId: original.id },
          );
        } catch (error) {
          if (pgErrorCode(error) === UNIQUE_VIOLATION)
            throw conflict('ALREADY_REVERSED', 'Déjà extournée');
          throw error;
        }
        await validateForPosting(tx, id);
        await postEntry(tx, id, userId);
        return repo.get(id);
      });
      return reply.status(201).send(entry!);
    },
  );
}
