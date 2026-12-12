import { createHash } from 'node:crypto';
import { and, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import {
  parseTeif,
  QuickEntryError,
  TeifError,
  teifDirection,
  teifToPurchase,
  teifToSale,
  type QuickEntryInput,
  type TeifInvoice,
  type TeifReviewNote,
  type TeifSaleReviewNote,
} from '@compta/domain';
import { accounts, imports, journalEntries, partners, tenants } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { AppError, conflict, notFound } from '../../errors.js';
import { accountsRepo } from '../accounts/repo.js';
import { createInvoiceDraft } from '../entries/quick.js';
import { postEntry } from '../entries/posting.js';
import { recordAudit } from '../../audit.js';

export const TEIF_MAX_BYTES = 2 * 1024 * 1024;

export type ImportReview = TeifReviewNote | TeifSaleReviewNote | 'SUPPLIER_NEW' | 'CLIENT_NEW';

export type TeifSide = 'sale' | 'purchase';

export interface TeifPreview {
  importId: string;
  fileName: string;
  invoice: TeifInvoice;
  /** A sale when the company issued the invoice, a purchase when it received it. */
  direction: TeifSide;
  /** The other party (the client of a sale, kept under this name for the import screen). */
  supplier: {
    id: string | null;
    name: string;
    matriculeFiscal: string;
    hasDefaultAccount: boolean;
  };
  /** The purchase as it will be built; `lines[].accountId` is the proposed account. */
  input: QuickEntryInput;
  review: ImportReview[];
}

export interface ConfirmChoices {
  /** Account for every invoice line (defaults to the proposed one). */
  accountId?: string | null;
  /** Save the chosen account as the supplier's usual account. */
  rememberAccount?: boolean;
  /** Post the entry right away instead of leaving a draft. */
  post?: boolean;
}

const asAppError = (e: unknown) =>
  e instanceof TeifError || e instanceof QuickEntryError
    ? new AppError(422, e.code, e.message, e.details)
    : e;

function parse(content: Buffer): TeifInvoice {
  try {
    return parseTeif(content.toString('utf8'));
  } catch (e) {
    throw asAppError(e);
  }
}

const companyMf = async (tx: Tx) =>
  (await tx.select({ mf: tenants.matriculeFiscal }).from(tenants))[0]!.mf;

/** Sale when we issued it; otherwise purchase (the purchase rules refuse a foreign buyer). */
const sideOf = (invoice: TeifInvoice, mf: string): TeifSide =>
  teifDirection(invoice, mf) === 'sale' ? 'sale' : 'purchase';

/** The other party of the invoice: the client of a sale, the supplier of a purchase. */
const otherParty = (invoice: TeifInvoice, side: TeifSide) =>
  side === 'sale' ? invoice.buyer : invoice.supplier;

/** Refuses an invoice already turned into an entry (another file, or typed by hand). */
async function checkNotImported(tx: Tx, invoice: TeifInvoice, side: TeifSide, exceptId?: string) {
  const party = otherParty(invoice, side);
  const [same] = await tx
    .select({ id: imports.id })
    .from(imports)
    .where(
      and(
        eq(imports.partnerMf, party.identifier),
        eq(imports.documentNumber, invoice.number),
        isNotNull(imports.entryId),
        exceptId ? ne(imports.id, exceptId) : undefined,
      ),
    );
  if (same) {
    throw conflict(
      'DUPLICATE_INVOICE',
      side === 'sale'
        ? `La facture ${invoice.number} à ${party.name ?? party.identifier} est déjà importée`
        : `La facture ${invoice.number} de ${party.name ?? party.identifier} est déjà importée`,
    );
  }
}

async function findPartner(tx: Tx, invoice: TeifInvoice, side: TeifSide) {
  const [p] = await tx
    .select()
    .from(partners)
    .where(eq(partners.matriculeFiscal, otherParty(invoice, side).identifier));
  return p ?? null;
}

async function buildEntryInput(
  tx: Tx,
  invoice: TeifInvoice,
  side: TeifSide,
  partner: Awaited<ReturnType<typeof findPartner>> | undefined,
): Promise<{ input: QuickEntryInput; review: ImportReview[] }> {
  const mf = await companyMf(tx);
  const role = side === 'sale' ? 'DEFAULT_REVENUE' : 'DEFAULT_EXPENSE';
  const fallback = (await accountsRepo(tx).listSystemAccounts()).find((s) => s.role === role);
  if (!fallback) {
    throw new AppError(
      422,
      'MISSING_SYSTEM_ACCOUNT',
      side === 'sale'
        ? 'Compte de produits par défaut manquant'
        : 'Compte de charges par défaut manquant',
    );
  }
  const party = otherParty(invoice, side);
  const known = {
    id: partner?.id ?? null,
    name: partner?.name ?? party.name ?? party.identifier,
    defaultAccountId: partner?.defaultAccountId ?? null,
    rsCode: partner?.rsCode ?? null,
  };
  try {
    if (side === 'sale') {
      return teifToSale(invoice, {
        companyMf: mf,
        client: known,
        defaultRevenueAccountId: fallback.accountId,
      });
    }
    return teifToPurchase(invoice, {
      companyMf: mf,
      supplier: {
        ...known,
      },
      defaultExpenseAccountId: fallback.accountId,
    });
  } catch (e) {
    throw asAppError(e);
  }
}

/**
 * Step 1: checks and stores the file, and describes what confirming will create. Nothing is
 * created in the books or in the partner list yet. Uploading the same pending file again
 * returns the same preview.
 */
export async function previewTeif(
  tx: Tx,
  ids: { tenantId: string; userId: string },
  file: { name: string; content: Buffer },
): Promise<TeifPreview> {
  if (file.content.length > TEIF_MAX_BYTES) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'Fichier trop volumineux (2 Mo au plus)');
  }
  const fileHash = createHash('sha256').update(file.content).digest('hex');
  const sameFile = await tx
    .select({ id: imports.id, entryId: imports.entryId })
    .from(imports)
    .where(eq(imports.fileHash, fileHash));
  if (sameFile.some((r) => r.entryId))
    throw conflict('DUPLICATE_FILE', 'Ce fichier a déjà été importé');

  const invoice = parse(file.content);
  const side = sideOf(invoice, await companyMf(tx));
  const party = otherParty(invoice, side);
  await checkNotImported(tx, invoice, side);
  const supplier = await findPartner(tx, invoice, side);
  const built = await buildEntryInput(tx, invoice, side, supplier);
  const review: ImportReview[] = [
    ...built.review,
    ...(supplier ? [] : ([side === 'sale' ? 'CLIENT_NEW' : 'SUPPLIER_NEW'] as const)),
  ];

  let importId = sameFile[0]?.id;
  if (!importId) {
    const [row] = await tx
      .insert(imports)
      .values({
        tenantId: ids.tenantId,
        kind: 'teif',
        fileHash,
        originalName: file.name.slice(0, 255),
        content: file.content,
        partnerMf: party.identifier,
        partnerName: party.name,
        documentNumber: invoice.number,
        review,
        createdBy: ids.userId,
      })
      .returning({ id: imports.id });
    importId = row!.id;
  }

  return {
    importId,
    fileName: file.name,
    invoice,
    direction: side,
    supplier: {
      id: supplier?.id ?? null,
      name: supplier?.name ?? party.name ?? party.identifier,
      matriculeFiscal: party.identifier,
      hasDefaultAccount: Boolean(supplier?.defaultAccountId),
    },
    input: built.input,
    review,
  };
}

/**
 * Step 2: creates the supplier if needed, then the draft (or posted) purchase. The invoice is
 * read again from the stored file, so what is booked is what was received.
 */
export async function confirmTeif(
  tx: Tx,
  ids: { tenantId: string; userId: string },
  importId: string,
  choices: ConfirmChoices = {},
): Promise<{ entryId: string; supplierId: string; supplierCreated: boolean }> {
  const [row] = await tx
    .select()
    .from(imports)
    .where(and(eq(imports.id, importId), eq(imports.kind, 'teif')))
    // A double click waits here, then sees the entry and stops (no second purchase entry).
    .for('update');
  if (!row) throw notFound('Import');
  if (row.entryId) throw conflict('IMPORT_DONE', 'Cette facture est déjà enregistrée');

  const invoice = parse(row.content);
  const side = sideOf(invoice, await companyMf(tx));
  const party = otherParty(invoice, side);
  await checkNotImported(tx, invoice, side, row.id);

  if (choices.accountId) {
    const [account] = await tx.select().from(accounts).where(eq(accounts.id, choices.accountId));
    if (!account || !account.isPostable || account.archivedAt) {
      throw new AppError(400, 'ACCOUNT_NOT_POSTABLE', 'Choisissez un compte imputable et actif');
    }
  }

  let supplier: Awaited<ReturnType<typeof findPartner>> | undefined = await findPartner(
    tx,
    invoice,
    side,
  );
  let created = false;
  const otherKind = side === 'sale' ? 'supplier' : 'client';
  if (supplier?.kind === otherKind) {
    [supplier] = await tx
      .update(partners)
      .set({ kind: 'both' })
      .where(eq(partners.id, supplier.id))
      .returning();
  }
  if (!supplier) {
    const isMf = /^[0-9]{7}[A-Z]{3}[0-9]{3}$/.test(party.identifier);
    [supplier] = await tx
      .insert(partners)
      .values({
        tenantId: ids.tenantId,
        kind: side === 'sale' ? 'client' : 'supplier',
        name: party.name ?? party.identifier,
        matriculeFiscal: isMf ? party.identifier : null,
      })
      .returning();
    created = true;
  }
  if (choices.rememberAccount && choices.accountId) {
    [supplier] = await tx
      .update(partners)
      .set({ defaultAccountId: choices.accountId })
      .where(eq(partners.id, supplier!.id))
      .returning();
  }

  const { input } = await buildEntryInput(tx, invoice, side, supplier);
  if (choices.accountId)
    input.lines = input.lines.map((l) => ({ ...l, accountId: choices.accountId! }));
  const entryId = await createInvoiceDraft(tx, ids, input, 'teif', 'DUPLICATE_INVOICE');
  await tx.update(imports).set({ entryId }).where(eq(imports.id, row.id));
  await recordAudit(tx, {
    tenantId: ids.tenantId,
    userId: ids.userId,
    action: 'import.confirm',
    targetType: 'import',
    targetId: row.id,
    details: {
      kind: 'teif',
      file: row.originalName,
      documentNumber: row.documentNumber,
      supplier: supplier!.name,
      direction: side,
      entryId,
      posted: Boolean(choices.post),
    },
  });
  if (choices.post) await postEntry(tx, entryId, ids.userId);
  return { entryId, supplierId: supplier!.id, supplierCreated: created };
}

/** Removes a pending upload (one not turned into an entry). */
export async function discardTeif(
  tx: Tx,
  importId: string,
  ids?: { tenantId: string; userId: string },
) {
  const deleted = await tx
    .delete(imports)
    .where(and(eq(imports.id, importId), isNull(imports.entryId), isNull(imports.confirmedAt)))
    .returning({ id: imports.id, kind: imports.kind, file: imports.originalName });
  if (!deleted.length) throw notFound('Import en attente');
  if (ids) {
    await recordAudit(tx, {
      tenantId: ids.tenantId,
      userId: ids.userId,
      action: 'import.discard',
      targetType: 'import',
      targetId: importId,
      details: { kind: deleted[0]!.kind, file: deleted[0]!.file },
    });
  }
}

/** Recent imports with their outcome, newest first. */
export async function listImports(tx: Tx, kind?: 'teif' | 'bank') {
  return tx
    .select({
      id: imports.id,
      kind: imports.kind,
      originalName: imports.originalName,
      partnerMf: imports.partnerMf,
      documentNumber: imports.documentNumber,
      partnerName: sql<string | null>`coalesce(${partners.name}, ${imports.partnerName})`,
      entryId: imports.entryId,
      entryNumber: journalEntries.number,
      entryStatus: journalEntries.status,
      confirmedAt: imports.confirmedAt,
      review: imports.review,
      createdAt: imports.createdAt,
    })
    .from(imports)
    .leftJoin(partners, eq(partners.matriculeFiscal, imports.partnerMf))
    .leftJoin(journalEntries, eq(journalEntries.id, imports.entryId))
    .where(kind ? eq(imports.kind, kind) : undefined)
    .orderBy(desc(imports.createdAt))
    .limit(100);
}

/** Preview then confirm in one go (tests and scripts). */
export async function importTeif(
  tx: Tx,
  ids: { tenantId: string; userId: string },
  file: { name: string; content: Buffer },
  choices: ConfirmChoices = {},
) {
  const preview = await previewTeif(tx, ids, file);
  const done = await confirmTeif(tx, ids, preview.importId, choices);
  return {
    ...done,
    importId: preview.importId,
    invoice: preview.invoice,
    review: preview.review,
    supplier: { id: done.supplierId, name: preview.supplier.name, created: done.supplierCreated },
  };
}
