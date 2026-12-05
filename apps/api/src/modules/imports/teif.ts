import { createHash } from 'node:crypto';
import { and, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import {
  parseTeif,
  QuickEntryError,
  TeifError,
  teifToPurchase,
  type QuickEntryInput,
  type TeifInvoice,
  type TeifReviewNote,
} from '@compta/domain';
import { accounts, imports, journalEntries, partners, tenants } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { AppError, conflict, notFound } from '../../errors.js';
import { accountsRepo } from '../accounts/repo.js';
import { createInvoiceDraft } from '../entries/quick.js';
import { postEntry } from '../entries/posting.js';
import { recordAudit } from '../../audit.js';

export const TEIF_MAX_BYTES = 2 * 1024 * 1024;

export type ImportReview = TeifReviewNote | 'SUPPLIER_NEW';

export interface TeifPreview {
  importId: string;
  fileName: string;
  invoice: TeifInvoice;
  /** The existing partner, or null when it will be created on confirm. */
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

/** Refuses an invoice already turned into an entry (another file, or typed by hand). */
async function checkNotImported(tx: Tx, invoice: TeifInvoice, exceptId?: string) {
  const [same] = await tx
    .select({ id: imports.id })
    .from(imports)
    .where(
      and(
        eq(imports.partnerMf, invoice.supplier.identifier),
        eq(imports.documentNumber, invoice.number),
        isNotNull(imports.entryId),
        exceptId ? ne(imports.id, exceptId) : undefined,
      ),
    );
  if (same) {
    throw conflict(
      'DUPLICATE_INVOICE',
      `La facture ${invoice.number} de ${invoice.supplier.name ?? invoice.supplier.identifier} est déjà importée`,
    );
  }
}

async function findSupplier(tx: Tx, invoice: TeifInvoice) {
  const [p] = await tx
    .select()
    .from(partners)
    .where(eq(partners.matriculeFiscal, invoice.supplier.identifier));
  return p ?? null;
}

async function buildPurchase(
  tx: Tx,
  invoice: TeifInvoice,
  supplier: Awaited<ReturnType<typeof findSupplier>> | undefined,
) {
  const [company] = await tx.select({ mf: tenants.matriculeFiscal }).from(tenants);
  const defaultExpense = (await accountsRepo(tx).listSystemAccounts()).find(
    (s) => s.role === 'DEFAULT_EXPENSE',
  );
  if (!defaultExpense)
    throw new AppError(422, 'MISSING_SYSTEM_ACCOUNT', 'Compte de charges par défaut manquant');
  try {
    return teifToPurchase(invoice, {
      companyMf: company!.mf,
      supplier: {
        id: supplier?.id ?? null,
        name: supplier?.name ?? invoice.supplier.name ?? invoice.supplier.identifier,
        defaultAccountId: supplier?.defaultAccountId ?? null,
        rsCode: supplier?.rsCode ?? null,
      },
      defaultExpenseAccountId: defaultExpense.accountId,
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
  await checkNotImported(tx, invoice);
  const supplier = await findSupplier(tx, invoice);
  const purchase = await buildPurchase(tx, invoice, supplier);
  const review: ImportReview[] = [
    ...purchase.review,
    ...(supplier ? [] : (['SUPPLIER_NEW'] as const)),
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
        partnerMf: invoice.supplier.identifier,
        partnerName: invoice.supplier.name,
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
    supplier: {
      id: supplier?.id ?? null,
      name: supplier?.name ?? invoice.supplier.name ?? invoice.supplier.identifier,
      matriculeFiscal: invoice.supplier.identifier,
      hasDefaultAccount: Boolean(supplier?.defaultAccountId),
    },
    input: purchase.input,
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
  await checkNotImported(tx, invoice, row.id);

  if (choices.accountId) {
    const [account] = await tx.select().from(accounts).where(eq(accounts.id, choices.accountId));
    if (!account || !account.isPostable || account.archivedAt) {
      throw new AppError(400, 'ACCOUNT_NOT_POSTABLE', 'Choisissez un compte imputable et actif');
    }
  }

  let supplier: Awaited<ReturnType<typeof findSupplier>> | undefined = await findSupplier(
    tx,
    invoice,
  );
  let created = false;
  if (supplier?.kind === 'client') {
    [supplier] = await tx
      .update(partners)
      .set({ kind: 'both' })
      .where(eq(partners.id, supplier.id))
      .returning();
  }
  if (!supplier) {
    const isMf = /^[0-9]{7}[A-Z]{3}[0-9]{3}$/.test(invoice.supplier.identifier);
    [supplier] = await tx
      .insert(partners)
      .values({
        tenantId: ids.tenantId,
        kind: 'supplier',
        name: invoice.supplier.name ?? invoice.supplier.identifier,
        matriculeFiscal: isMf ? invoice.supplier.identifier : null,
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

  const { input } = await buildPurchase(tx, invoice, supplier);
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
