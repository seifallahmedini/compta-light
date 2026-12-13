import { eq } from 'drizzle-orm';
import type { QuickEntryInput } from '@compta/domain';
import { bankLines, documents, journalEntries } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { AppError, notFound } from '../../errors.js';
import { recordAudit } from '../../audit.js';
import { createInvoiceDraft } from '../entries/quick.js';
import { postEntry } from '../entries/posting.js';
import { confirmTeif, type ConfirmChoices } from '../imports/teif.js';
import { getDocument } from './repo.js';
import { resolvePartner } from './proposal.js';

type Ids = { tenantId: string; userId: string };

export type ConfirmBody =
  | { kind: 'quick'; input: QuickEntryInput; post: boolean; remember?: boolean }
  | ({ kind: 'teif' } & ConfirmChoices);

async function link(
  tx: Tx,
  ids: Ids,
  id: string,
  target: { entryId: string } | { bankLineId: string },
  how: 'created' | 'attached',
) {
  await tx
    .update(documents)
    .set(
      'entryId' in target
        ? { entryId: target.entryId, bankLineId: null }
        : { bankLineId: target.bankLineId, entryId: null },
    )
    .where(eq(documents.id, id));
  const doc = await getDocument(tx, id);
  await recordAudit(tx, {
    ...ids,
    action: 'document.linked',
    targetType: 'document',
    targetId: id,
    details: { name: doc.originalName, how, ...target },
  });
  return doc;
}

const ensureOpen = async (tx: Tx, id: string) => {
  const doc = await getDocument(tx, id);
  if (doc.status !== 'inbox') {
    throw new AppError(
      409,
      'DOCUMENT_NOT_IN_INBOX',
      doc.status === 'linked'
        ? 'Ce document justifie déjà une écriture'
        : 'Ce document a été écarté : restaurez-le d’abord',
    );
  }
  return doc;
};

/**
 * Books a document: a receipt through the same quick entry as the invoice screen, an
 * El Fatoora file through the import confirm. The new entry (draft or posted) is linked.
 */
export async function confirmDocument(tx: Tx, ids: Ids, id: string, body: ConfirmBody) {
  const doc = await ensureOpen(tx, id);
  let entryId: string;
  if (doc.kind === 'receipt') {
    if (body.kind !== 'quick') {
      throw new AppError(400, 'CONFIRM_KIND', 'Ce document se saisit comme une facture');
    }
    const source = body.input.kind === 'sale' ? 'quick-sale' : 'quick-purchase';
    const input = await resolvePartner(tx, ids.tenantId, doc, body.input, body.remember ?? false);
    entryId = await createInvoiceDraft(tx, ids, input, source);
    if (body.post) await postEntry(tx, entryId, ids.userId);
  } else {
    if (body.kind !== 'teif' || !doc.importId) {
      throw new AppError(
        400,
        'CONFIRM_KIND',
        'Ce document s’enregistre comme un fichier El Fatoora',
      );
    }
    const { kind: _k, ...choices } = body;
    entryId = (await confirmTeif(tx, ids, doc.importId, choices)).entryId;
  }
  return link(tx, ids, id, { entryId }, 'created');
}

/** Attaches a document to an entry or a bank line that already exists (locked months too). */
export async function linkDocument(
  tx: Tx,
  ids: Ids,
  id: string,
  target: { entryId?: string | null; bankLineId?: string | null },
) {
  const entryId = target.entryId ?? null;
  const bankLineId = target.bankLineId ?? null;
  if ((entryId === null) === (bankLineId === null)) {
    throw new AppError(400, 'LINK_TARGET', 'Choisissez une écriture ou une opération bancaire');
  }
  await ensureOpen(tx, id);
  if (entryId) {
    const [e] = await tx
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(eq(journalEntries.id, entryId));
    if (!e) throw notFound('Écriture');
    return link(tx, ids, id, { entryId }, 'attached');
  }
  const [l] = await tx
    .select({ id: bankLines.id })
    .from(bankLines)
    .where(eq(bankLines.id, bankLineId!));
  if (!l) throw notFound('Opération bancaire');
  return link(tx, ids, id, { bankLineId: bankLineId! }, 'attached');
}

/** Detaches a document (back to the inbox). */
export async function unlinkDocument(tx: Tx, ids: Ids, id: string) {
  const doc = await getDocument(tx, id);
  if (doc.status !== 'linked') return doc;
  await tx.update(documents).set({ entryId: null, bankLineId: null }).where(eq(documents.id, id));
  return getDocument(tx, id);
}
