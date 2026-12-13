import { eq } from 'drizzle-orm';
import {
  checkReading,
  mergeSuggestions,
  type CheckedReading,
  type DocumentSuggestions,
  type DocumentView,
} from '@compta/domain';
import { documents, tenants } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { AppError, conflict } from '../../errors.js';
import { recordAudit } from '../../audit.js';
import { AiTimeoutError, type ReadableMime, type ReceiptReader } from '../../ai/reader.js';
import { aiReadingEnabled } from '../owner/aiSettings.js';
import { documentFile, getDocument } from './repo.js';

export type ReadOutcome = 'ok' | 'checks_failed' | 'error' | 'timeout';

export interface ReadResult {
  outcome: ReadOutcome;
  model: string;
  retried: boolean;
}

const READABLE = new Set<string>(['application/pdf', 'image/jpeg', 'image/png']);

type InTenant = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;

/**
 * Reads one inbox receipt with the AI model, in three parts so that no database transaction
 * stays open while the model works: load the file, call the model, save the result. A failed
 * check gets one more reading with the larger model; the result is never corrected, only
 * marked. Errors and timeouts leave the document as it was.
 */
export async function readDocument(opts: {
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
    if (doc.kind !== 'receipt' || doc.status !== 'inbox' || !READABLE.has(f.mime)) {
      throw new AppError(
        409,
        'DOCUMENT_NOT_READABLE',
        'Seuls les PDF et les photos à traiter peuvent être lus automatiquement',
      );
    }
    // Our own matricule tells a sale we issued from a supplier's invoice.
    const [company] = await tx.select({ mf: tenants.matriculeFiscal }).from(tenants);
    return { bytes: f.content, mime: f.mime as ReadableMime, companyMf: company?.mf ?? '' };
  });

  let result: ReadResult = { outcome: 'ok', model: models.main, retried: false };
  let checked: CheckedReading | null = null;
  try {
    const { companyMf, ...input } = file;
    checked = checkReading(await reader.read({ ...input, model: models.main }), today, companyMf);
    if (checked.failed) {
      result = { outcome: 'ok', model: models.fallback, retried: true };
      const second = checkReading(
        await reader.read({ ...input, model: models.fallback }),
        today,
        companyMf,
      );
      // Keep the second reading unless it is worse (it failed and the first had a total).
      if (!second.failed || !checked.suggestions.totalTtc) checked = second;
      if (checked.failed) result.outcome = 'checks_failed';
    }
  } catch (error) {
    result.outcome = error instanceof AiTimeoutError ? 'timeout' : 'error';
    checked = null;
  }

  const document = await inTenant(async (tx) => {
    const doc = await getDocument(tx, id);
    const stamp: DocumentSuggestions['ai'] = { ...result, at: new Date().toISOString() };
    if (doc.status === 'inbox') {
      const suggestions = checked
        ? { ...mergeSuggestions(doc.suggestions, checked.suggestions), ai: stamp }
        : { ...doc.suggestions, ai: stamp };
      await tx.update(documents).set({ suggestions }).where(eq(documents.id, id));
    }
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
