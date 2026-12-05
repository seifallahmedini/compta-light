import { createHash } from 'node:crypto';
import { and, eq, isNotNull } from 'drizzle-orm';
import {
  parseTeif,
  QuickEntryError,
  TeifError,
  teifToPurchase,
  type TeifInvoice,
  type TeifReviewNote,
} from '@compta/domain';
import { imports, partners, tenants } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { AppError, conflict } from '../../errors.js';
import { accountsRepo } from '../accounts/repo.js';
import { createInvoiceDraft } from '../entries/quick.js';

export const TEIF_MAX_BYTES = 2 * 1024 * 1024;

export interface TeifImportResult {
  importId: string;
  entryId: string;
  invoice: TeifInvoice;
  supplier: { id: string; name: string; created: boolean };
  review: (TeifReviewNote | 'SUPPLIER_CREATED')[];
}

/**
 * Imports one El Fatoora (TEIF) supplier invoice as a purchase draft. Refuses the same file
 * twice and the same (supplier, invoice number) twice, as long as the earlier draft or entry
 * exists. The file is stored as received.
 */
export async function importTeif(
  tx: Tx,
  ids: { tenantId: string; userId: string },
  file: { name: string; content: Buffer },
): Promise<TeifImportResult> {
  if (file.content.length > TEIF_MAX_BYTES) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'Fichier trop volumineux (2 Mo au plus)');
  }
  const fileHash = createHash('sha256').update(file.content).digest('hex');
  const [sameFile] = await tx
    .select({ id: imports.id })
    .from(imports)
    .where(and(eq(imports.fileHash, fileHash), isNotNull(imports.entryId)));
  if (sameFile) throw conflict('DUPLICATE_FILE', 'Ce fichier a déjà été importé');

  let invoice: TeifInvoice;
  try {
    invoice = parseTeif(file.content.toString('utf8'));
  } catch (e) {
    if (e instanceof TeifError) throw new AppError(422, e.code, e.message, e.details);
    throw e;
  }

  const [sameInvoice] = await tx
    .select({ id: imports.id })
    .from(imports)
    .where(
      and(
        eq(imports.partnerMf, invoice.supplier.identifier),
        eq(imports.documentNumber, invoice.number),
        isNotNull(imports.entryId),
      ),
    );
  if (sameInvoice) {
    throw conflict(
      'DUPLICATE_INVOICE',
      `La facture ${invoice.number} de ${invoice.supplier.name ?? invoice.supplier.identifier} est déjà importée`,
    );
  }

  // The supplier, found by matricule fiscal or created from the invoice.
  let created = false;
  let [supplier] = await tx
    .select()
    .from(partners)
    .where(eq(partners.matriculeFiscal, invoice.supplier.identifier));
  if (supplier && supplier.kind === 'client') {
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

  const [company] = await tx.select({ mf: tenants.matriculeFiscal }).from(tenants);
  const defaultExpense = (await accountsRepo(tx).listSystemAccounts()).find(
    (s) => s.role === 'DEFAULT_EXPENSE',
  );
  if (!defaultExpense)
    throw new AppError(422, 'MISSING_SYSTEM_ACCOUNT', 'Compte de charges par défaut manquant');

  let purchase;
  try {
    purchase = teifToPurchase(invoice, {
      companyMf: company!.mf,
      supplier: {
        id: supplier!.id,
        name: supplier!.name,
        defaultAccountId: supplier!.defaultAccountId,
        rsCode: supplier!.rsCode,
      },
      defaultExpenseAccountId: defaultExpense.accountId,
    });
  } catch (e) {
    if (e instanceof TeifError || e instanceof QuickEntryError)
      throw new AppError(422, e.code, e.message, e.details);
    throw e;
  }

  const entryId = await createInvoiceDraft(tx, ids, purchase.input, 'teif', 'DUPLICATE_INVOICE');
  const review = [...purchase.review, ...(created ? (['SUPPLIER_CREATED'] as const) : [])];
  const [row] = await tx
    .insert(imports)
    .values({
      tenantId: ids.tenantId,
      kind: 'teif',
      fileHash,
      originalName: file.name.slice(0, 255),
      content: file.content,
      partnerMf: invoice.supplier.identifier,
      documentNumber: invoice.number,
      entryId,
      review,
      createdBy: ids.userId,
    })
    .returning({ id: imports.id });

  return {
    importId: row!.id,
    entryId,
    invoice,
    supplier: { id: supplier!.id, name: supplier!.name, created },
    review,
  };
}
