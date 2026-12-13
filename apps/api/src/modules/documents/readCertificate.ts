import { eq } from 'drizzle-orm';
import {
  checkCertificate,
  type CheckedCertificate,
  type DocumentSuggestions,
  type DocumentView,
} from '@compta/domain';
import { documents, rsCertificates } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { AppError, conflict } from '../../errors.js';
import { recordAudit } from '../../audit.js';
import { AiTimeoutError, type ReadableMime, type ReceiptReader } from '../../ai/reader.js';
import { aiReadingEnabled } from '../owner/aiSettings.js';
import { documentFile, getDocument } from './repo.js';
import type { ReadResult } from './read.js';

const READABLE = new Set<string>(['application/pdf', 'image/jpeg', 'image/png']);

type InTenant = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;

/**
 * Reads one retenue à la source certificate with the AI model, like a receipt: load the file,
 * call the model with no transaction open, save the result. A failed check gets one more
 * reading with the larger model; nothing is corrected, only marked. Bank statements and
 * already confirmed certificates are refused; the month of the document never changes here.
 */
export async function readCertificateDocument(opts: {
  inTenant: InTenant;
  reader: ReceiptReader;
  ids: { tenantId: string; userId: string };
  id: string;
  models: { main: string; fallback: string };
  today: string;
}): Promise<{ document: DocumentView; reading: ReadResult }> {
  const { inTenant, reader, ids, id, models, today } = opts;

  const file = await inTenant(async (tx) => {
    if (!(await aiReadingEnabled(tx))) {
      throw conflict('AI_DISABLED', 'La lecture automatique est désactivée pour cette société');
    }
    const doc = await getDocument(tx, id);
    const f = await documentFile(tx, id);
    const [confirmed] = await tx
      .select({ id: rsCertificates.id })
      .from(rsCertificates)
      .where(eq(rsCertificates.documentId, id));
    if (doc.kind !== 'rs_certificate' || confirmed || !READABLE.has(f.mime)) {
      throw new AppError(
        409,
        'DOCUMENT_NOT_READABLE',
        'Seuls les certificats de retenue à lire (PDF ou photo) peuvent l’être automatiquement',
      );
    }
    return { bytes: f.content, mime: f.mime as ReadableMime };
  });

  let result: ReadResult = { outcome: 'ok', model: models.main, retried: false };
  let checked: CheckedCertificate | null = null;
  try {
    checked = checkCertificate(
      await reader.readCertificate({ ...file, model: models.main }),
      today,
    );
    if (checked.failed) {
      result = { outcome: 'ok', model: models.fallback, retried: true };
      const second = checkCertificate(
        await reader.readCertificate({ ...file, model: models.fallback }),
        today,
      );
      // Keep the second reading unless it is worse (it failed and the first had an amount).
      if (!second.failed || !checked.suggestions.amount) checked = second;
      if (checked.failed) result.outcome = 'checks_failed';
    }
  } catch (error) {
    result.outcome = error instanceof AiTimeoutError ? 'timeout' : 'error';
    checked = null;
  }

  const document = await inTenant(async (tx) => {
    const doc = await getDocument(tx, id);
    const stamp: DocumentSuggestions['ai'] = { ...result, at: new Date().toISOString() };
    const suggestions: DocumentSuggestions = checked
      ? { ...doc.suggestions, certificate: checked.suggestions, ai: stamp }
      : { ...doc.suggestions, ai: stamp };
    await tx.update(documents).set({ suggestions }).where(eq(documents.id, id));
    await recordAudit(tx, {
      ...ids,
      action: 'document.ai_read',
      targetType: 'document',
      targetId: id,
      details: { ...result },
    });
    return getDocument(tx, id);
  });
  return { document, reading: result };
}
