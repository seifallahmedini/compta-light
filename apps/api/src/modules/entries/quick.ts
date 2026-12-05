import { eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  buildQuickEntry,
  EntrySchema,
  QuickEntryError,
  QuickEntryInputSchema,
  type EntryInput,
  type QuickEntryInput,
  type SystemAccountRole,
} from '@compta/domain';
import { accounts, journals, partners, taxRates } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { AppError, conflict, notFound } from '../../errors.js';
import { accountsRepo } from '../accounts/repo.js';
import { auth, requireAuth } from '../auth/session.js';
import { checkDraft } from './routes.js';
import { entriesRepo } from './repo.js';

export type InvoiceSource = 'quick-sale' | 'quick-purchase' | 'teif';

/** Sources that represent the same kind of document, for duplicate detection. */
const SAME_DOCUMENTS: Record<'sale' | 'purchase', InvoiceSource[]> = {
  sale: ['quick-sale'],
  purchase: ['quick-purchase', 'teif'],
};

/** Builds the draft from a sale or purchase invoice, with the same domain code as the preview. */
async function build(tx: Tx, input: QuickEntryInput, duplicateCode: string) {
  let partnerName = input.partnerName ?? null;
  if (input.partnerId) {
    const [partner] = await tx.select().from(partners).where(eq(partners.id, input.partnerId));
    if (!partner) throw notFound('Tiers');
    partnerName = partnerName || partner.name;
    const sources = SAME_DOCUMENTS[input.kind];
    // The same invoice number from the same partner was already entered (typed or imported)
    // and is still standing: a reversed one may be entered again, corrected.
    const [dup] = await tx
      .execute<{ number: string | null }>(
        sql`
      select e.number from journal_entries e
      where e.source_type in (${sql.join(
        sources.map((x) => sql`${x}`),
        sql`, `,
      )})
        and e.source_ref = ${input.reference}
        and e.reverses_entry_id is null
        and not exists (select 1 from journal_entries r where r.reverses_entry_id = e.id)
        and exists (select 1 from entry_lines l where l.entry_id = e.id and l.partner_id = ${input.partnerId})
      limit 1`,
      )
      .then((r) => r.rows);
    if (dup) {
      throw conflict(
        duplicateCode,
        `La facture ${input.reference} de ${partner.name} est déjà saisie${dup.number ? ` (${dup.number})` : ' (brouillon)'}`,
      );
    }
  }

  const system = Object.fromEntries(
    (await accountsRepo(tx).listSystemAccounts()).map((s) => [s.role, s.accountId]),
  ) as Partial<Record<SystemAccountRole, string>>;
  const ids = input.lines.map((l) => l.accountId);
  const codes = new Map(
    (
      await tx
        .select({ id: accounts.id, code: accounts.code })
        .from(accounts)
        .where(inArray(accounts.id, ids))
    ).map((a) => [a.id, a.code]),
  );
  const rates = await tx.select().from(taxRates);

  let built;
  try {
    built = buildQuickEntry(
      { ...input, partnerName },
      { rates, system, accountCode: (id) => codes.get(id) },
    );
  } catch (e) {
    if (e instanceof QuickEntryError) throw new AppError(422, e.code, e.message, e.details);
    throw e;
  }
  const [journal] = await tx.select().from(journals).where(eq(journals.code, built.journalCode));
  if (!journal) throw notFound('Journal');
  const entry: EntryInput = {
    journalId: journal.id,
    date: input.date,
    label: built.label,
    lines: built.lines.map(({ role: _role, ...l }) => l),
  };
  return entry;
}

/** Creates the draft entry for an invoice (typed or imported) and returns its id. */
export async function createInvoiceDraft(
  tx: Tx,
  ids: { tenantId: string; userId: string },
  input: QuickEntryInput,
  source: InvoiceSource,
  duplicateCode = 'QUICK_DUPLICATE',
): Promise<string> {
  const entry = await build(tx, input, duplicateCode);
  await checkDraft(tx, entry);
  return entriesRepo(tx).createDraft(ids.tenantId, ids.userId, entry, {
    sourceType: source,
    sourceRef: input.reference,
    sourceInput: input,
  });
}

export async function quickEntryRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);

  app.post(
    '/entries/quick',
    { schema: { body: QuickEntryInputSchema, response: { 201: EntrySchema } } },
    async (request, reply) => {
      const { tenantId, userId } = auth(request);
      const created = await request.tenantTx(async (tx) => {
        const source = request.body.kind === 'sale' ? 'quick-sale' : 'quick-purchase';
        const id = await createInvoiceDraft(tx, { tenantId, userId }, request.body, source);
        return entriesRepo(tx).get(id);
      });
      return reply.status(201).send(created!);
    },
  );
}
