import { createHash } from 'node:crypto';
import { and, desc, eq, inArray, isNotNull, isNull, notInArray, or, sql } from 'drizzle-orm';
import {
  documentMonth,
  type DocumentKind,
  type DocumentSuggestions,
  type DocumentView,
} from '@compta/domain';
import { documents, journalEntries, periods, rsCertificates } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { pgErrorCode, UNIQUE_VIOLATION } from '../../db/pgError.js';
import { AppError, conflict, notFound } from '../../errors.js';
import { recordAudit } from '../../audit.js';
import { proposalContext, withProposal } from './proposal.js';

export type SniffedType = 'application/pdf' | 'image/jpeg' | 'image/png' | 'application/xml';

/** Reads the file type from its first bytes; the name and the browser's type are not trusted. */
export function sniff(content: Buffer): SniffedType | null {
  if (content.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff) return 'image/jpeg';
  if (content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png';
  const head = content
    .subarray(0, 64)
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart();
  if (head.startsWith('<?xml') || head.startsWith('<')) return 'application/xml';
  return null;
}

const statusSql = sql<DocumentView['status']>`case
  when ${documents.discardedAt} is not null then 'discarded'
  when ${documents.entryId} is not null or ${documents.bankLineId} is not null then 'linked'
  else 'inbox' end`;

const columns = {
  id: documents.id,
  kind: documents.kind,
  month: documents.month,
  status: statusSql,
  originalName: documents.originalName,
  mime: documents.mime,
  size: documents.size,
  suggestions: documents.suggestions,
  importId: documents.importId,
  entryId: documents.entryId,
  bankLineId: documents.bankLineId,
  entryNumber: journalEntries.number,
  entryDate: journalEntries.entryDate,
  entryLabel: journalEntries.label,
  createdAt: documents.createdAt,
};

type Row = {
  [K in keyof typeof columns]: unknown;
};

const view = (r: Row): DocumentView => ({
  id: r.id as string,
  kind: r.kind as DocumentKind,
  month: (r.month as string | null) ?? null,
  status: r.status as DocumentView['status'],
  originalName: r.originalName as string,
  mime: r.mime as string,
  size: r.size as number,
  suggestions: (r.suggestions ?? {}) as DocumentSuggestions,
  importId: (r.importId as string | null) ?? null,
  entryId: (r.entryId as string | null) ?? null,
  bankLineId: (r.bankLineId as string | null) ?? null,
  entry: r.entryId
    ? {
        number: (r.entryNumber as string | null) ?? null,
        date: String(r.entryDate),
        label: String(r.entryLabel ?? ''),
      }
    : null,
  createdAt: new Date(r.createdAt as string | Date).toISOString(),
});

const base = (tx: Tx) =>
  tx
    .select(columns)
    .from(documents)
    .leftJoin(journalEntries, eq(journalEntries.id, documents.entryId));

/** Kinds that prove a month and are never booked: kept out of the inbox. */
export const PROOF_KINDS = ['rs_certificate', 'bank_statement'] as const;

export async function listDocuments(
  tx: Tx,
  status: 'inbox' | 'linked' | 'discarded' | 'all',
): Promise<DocumentView[]> {
  const linked = or(isNotNull(documents.entryId), isNotNull(documents.bankLineId));
  const where =
    status === 'all'
      ? undefined
      : status === 'discarded'
        ? isNotNull(documents.discardedAt)
        : status === 'linked'
          ? and(isNull(documents.discardedAt), linked)
          : and(
              isNull(documents.discardedAt),
              isNull(documents.entryId),
              isNull(documents.bankLineId),
            );
  const rows = await base(tx)
    .where(and(where, notInArray(documents.kind, [...PROOF_KINDS])))
    .orderBy(desc(documents.createdAt));
  return rows.map(view);
}

/** The certificates and statements kept for one month (YYYY-MM), newest first. */
export async function listProofs(tx: Tx, month: string): Promise<DocumentView[]> {
  const rows = await base(tx)
    .where(
      and(
        inArray(documents.kind, [...PROOF_KINDS]),
        eq(documents.month, month),
        isNull(documents.discardedAt),
      ),
    )
    .orderBy(desc(documents.createdAt));
  return rows.map(view);
}

/** Whether the company has a period for this month (a fiscal year covering it). */
export async function monthIsOpen(tx: Tx, month: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: periods.id })
    .from(periods)
    .where(sql`to_char(${periods.startDate}, 'YYYY-MM') = ${month}`)
    .limit(1);
  return Boolean(row);
}

export async function getDocument(tx: Tx, id: string): Promise<DocumentView> {
  const [row] = await base(tx).where(eq(documents.id, id));
  if (!row) throw notFound('Document');
  return view(row);
}

/** Documents with their proposal (inbox receipts only), for the owner's screens. */
export async function withProposals(tx: Tx, docs: DocumentView[]): Promise<DocumentView[]> {
  if (!docs.some((d) => d.kind === 'receipt' && d.status === 'inbox')) return docs;
  const ctx = await proposalContext(tx);
  return docs.map((d) => withProposal(d, ctx));
}

export interface NewDocument {
  tenantId: string;
  userId: string;
  name: string;
  content: Buffer;
  mime: SniffedType;
  kind: DocumentKind;
  suggestions?: DocumentSuggestions;
  importId?: string | null;
  /** YYYY-MM: required for certificates and statements. */
  month?: string | null;
}

export const fileHash = (content: Buffer) => createHash('sha256').update(content).digest('hex');

/** Stores a new document; the same bytes twice for a company is a 409 with the first id. */
export async function insertDocument(tx: Tx, d: NewDocument): Promise<DocumentView> {
  const hash = fileHash(d.content);
  const [existing] = await tx
    .select({ id: documents.id })
    .from(documents)
    .where(eq(documents.fileHash, hash));
  if (existing) {
    throw conflict('DOCUMENT_DUPLICATE', 'Ce fichier est déjà dans vos documents', {
      id: existing.id,
    });
  }
  let id: string;
  try {
    const [row] = await tx
      .insert(documents)
      .values({
        tenantId: d.tenantId,
        kind: d.kind,
        originalName: d.name.slice(0, 200),
        mime: d.mime,
        size: d.content.length,
        fileHash: hash,
        content: d.content,
        suggestions: d.suggestions ?? {},
        importId: d.importId ?? null,
        month: d.month ?? null,
        createdBy: d.userId,
      })
      .returning({ id: documents.id });
    id = row!.id;
  } catch (error) {
    if (pgErrorCode(error) === UNIQUE_VIOLATION) {
      throw conflict('DOCUMENT_DUPLICATE', 'Ce fichier est déjà dans vos documents');
    }
    throw error;
  }
  await recordAudit(tx, {
    tenantId: d.tenantId,
    userId: d.userId,
    action: 'document.uploaded',
    targetType: 'document',
    targetId: id,
    details: { name: d.name, kind: d.kind, ...(d.month ? { month: d.month } : {}) },
  });
  return getDocument(tx, id);
}

export async function setDiscarded(
  tx: Tx,
  ctx: { tenantId: string; userId: string },
  id: string,
  discarded: boolean,
): Promise<DocumentView> {
  const doc = await getDocument(tx, id);
  if (discarded && doc.status === 'linked') {
    throw new AppError(
      409,
      'DOCUMENT_LINKED',
      'Ce document justifie une écriture : détachez-le avant de l’écarter',
    );
  }
  await tx
    .update(documents)
    .set({ discardedAt: discarded ? new Date() : null })
    .where(eq(documents.id, id));
  if (discarded && doc.kind === 'rs_certificate') {
    // A discarded certificate no longer counts for its month.
    await tx.delete(rsCertificates).where(eq(rsCertificates.documentId, id));
    await recordAudit(tx, {
      ...ctx,
      action: 'certificate.removed',
      targetType: 'document',
      targetId: id,
      details: { name: doc.originalName },
    });
  }
  if (discarded) {
    await recordAudit(tx, {
      ...ctx,
      action: 'document.discarded',
      targetType: 'document',
      targetId: id,
      details: { name: doc.originalName },
    });
  }
  return getDocument(tx, id);
}

/**
 * Deletes a document for good: its file, what was read from it and the certificate saved from
 * it (cascade). Refused while it justifies an entry or a bank line, and once its month is
 * closed, since the closed month's proofs must stay as they were declared.
 */
export async function deleteDocument(
  tx: Tx,
  ctx: { tenantId: string; userId: string },
  id: string,
): Promise<void> {
  const [doc] = await withProposals(tx, [await getDocument(tx, id)]);
  if (doc!.status === 'linked') {
    throw new AppError(
      409,
      'DOCUMENT_LINKED',
      'Ce document justifie une écriture : détachez-le avant de le supprimer',
    );
  }
  const month = documentMonth({
    kind: doc!.kind,
    month: doc!.month,
    proposalDate: doc!.proposal?.date?.value ?? doc!.suggestions.date?.value ?? null,
    createdAt: doc!.createdAt,
  });
  const [locked] = await tx
    .select({ id: periods.id })
    .from(periods)
    .where(
      and(eq(periods.status, 'locked'), sql`to_char(${periods.startDate}, 'YYYY-MM') = ${month}`),
    )
    .limit(1);
  if (locked) {
    throw conflict('MONTH_CLOSED', 'Ce document appartient à un mois clôturé', { month });
  }
  await tx.delete(documents).where(eq(documents.id, id));
  await recordAudit(tx, {
    ...ctx,
    action: 'document.deleted',
    targetType: 'document',
    targetId: id,
    details: { name: doc!.originalName, kind: doc!.kind, month },
  });
}

/** The stored file, for download. */
export async function documentFile(tx: Tx, id: string) {
  const [row] = await tx
    .select({ name: documents.originalName, mime: documents.mime, content: documents.content })
    .from(documents)
    .where(eq(documents.id, id));
  if (!row) throw notFound('Document');
  return row;
}
