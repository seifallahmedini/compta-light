import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  CertificateProposalSchema,
  ConfirmCertificateInputSchema,
  DOCUMENT_MAX_BYTES,
  RsCertificateSchema,
  DocumentListQuerySchema,
  DocumentSchema,
  isValidIsoDate,
  MissingDocumentSchema,
  QuickEntryInputSchema,
  suggestFromText,
  type DocumentSuggestions,
  type TextItem,
} from '@compta/domain';
import { tenants } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { pdfTextItems } from '../imports/pdfText.js';
import { previewTeif } from '../imports/teif.js';
import { confirmDocument, linkDocument, unlinkDocument } from './confirm.js';
import { missingDocuments, yearRange } from './missing.js';
import { readDocument } from './read.js';
import { readCertificateDocument } from './readCertificate.js';
import { certificateProposal, confirmCertificate } from './certificates.js';
import { tunisToday } from '../dashboard/queries.js';
import { AppError } from '../../errors.js';
import { auth, requireAuth } from '../auth/session.js';
import {
  deleteDocument,
  documentFile,
  getDocument,
  insertDocument,
  withProposals,
  listDocuments,
  listProofs,
  monthIsOpen,
  setDiscarded,
  sniff,
} from './repo.js';

const IdParams = z.object({ id: z.string().uuid() });
const ConfirmBodySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('quick'),
    input: QuickEntryInputSchema,
    post: z.boolean(),
    /** Keep this account and rate on the partner for next time. */
    remember: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('teif'),
    accountId: z.string().uuid().nullish(),
    rememberAccount: z.boolean().optional(),
    post: z.boolean().optional(),
  }),
]);
const LinkBodySchema = z.object({
  entryId: z.string().uuid().nullish(),
  bankLineId: z.string().uuid().nullish(),
});
const MonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois attendu au format AAAA-MM');
const UploadQuerySchema = z.object({
  kind: z.enum(['rs_certificate', 'bank_statement']).optional(),
  month: MonthSchema.optional(),
});
const ProofsQuerySchema = z.object({ month: MonthSchema });
const PROOF_TYPES_MESSAGE = 'Formats acceptés : PDF ou photo JPEG ou PNG';
const TYPES_MESSAGE = 'Formats acceptés : PDF, photo JPEG ou PNG, fichier El Fatoora (XML)';

/** Reads the single uploaded file; the type comes from the content. */
async function readUpload(request: FastifyRequest) {
  if (!request.isMultipart()) throw new AppError(415, 'UNSUPPORTED_MEDIA', TYPES_MESSAGE);
  const file = await request.file();
  if (!file) throw new AppError(400, 'FILE_MISSING', 'Aucun fichier reçu');
  const content = await file.toBuffer().catch((e: { code?: string }) => {
    if (e.code === 'FST_REQ_FILE_TOO_LARGE') {
      throw new AppError(413, 'FILE_TOO_LARGE', 'Fichier trop volumineux (10 Mo au plus)');
    }
    throw e;
  });
  const mime = sniff(content);
  if (!mime) throw new AppError(415, 'UNSUPPORTED_MEDIA', TYPES_MESSAGE);
  return { name: file.filename || 'document', content, mime };
}

/** The PDF's text as lines, top to bottom (items on the same baseline joined). */
export function textLines(items: TextItem[]): string {
  const sorted = [...items].sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  const lines: string[] = [];
  let current: TextItem[] = [];
  for (const item of sorted) {
    const prev = current[0];
    if (prev && (prev.page !== item.page || Math.abs(prev.y - item.y) > 2)) {
      lines.push(current.map((i) => i.str.trim()).join(' '));
      current = [];
    }
    current.push(item);
  }
  if (current.length) lines.push(current.map((i) => i.str.trim()).join(' '));
  return lines.join('\n');
}

/** Suggestions from a PDF's text layer; a scan or an unreadable file simply gives none. */
async function pdfSuggestions(tx: Tx, content: Buffer): Promise<DocumentSuggestions> {
  try {
    const text = textLines(await pdfTextItems(content));
    if (!text) return {};
    const [company] = await tx.select({ mf: tenants.matriculeFiscal }).from(tenants);
    return suggestFromText(text, company?.mf ?? '');
  } catch {
    return {};
  }
}

export async function documentsRoutes(fastify: FastifyInstance): Promise<void> {
  await fastify.register(multipart, {
    limits: { fileSize: DOCUMENT_MAX_BYTES, files: 1, fields: 0 },
  });
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);

  app.get(
    '/documents',
    {
      schema: { querystring: DocumentListQuerySchema, response: { 200: z.array(DocumentSchema) } },
    },
    async (request) =>
      request.tenantTx(async (tx) =>
        withProposals(tx, await listDocuments(tx, request.query.status)),
      ),
  );

  /** The certificates and statements of one month. */
  app.get(
    '/documents/proofs',
    { schema: { querystring: ProofsQuerySchema, response: { 200: z.array(DocumentSchema) } } },
    async (request) => request.tenantTx((tx) => listProofs(tx, request.query.month)),
  );

  /**
   * One file (field "file"): stored in the inbox. With `kind=rs_certificate` or
   * `kind=bank_statement` and a `month`, it is kept as proof for that month instead; a statement
   * is never read.
   */
  app.post('/documents', { schema: { querystring: UploadQuerySchema } }, async (request, reply) => {
    const { tenantId, userId } = auth(request);
    const file = await readUpload(request);
    const proof = request.query.kind;
    if (proof) {
      if (file.mime === 'application/xml')
        throw new AppError(415, 'UNSUPPORTED_MEDIA', PROOF_TYPES_MESSAGE);
      // A certificate defaults to this month until it is read; a statement must say its month.
      const month =
        request.query.month ?? (proof === 'rs_certificate' ? tunisToday().slice(0, 7) : null);
      if (!month) {
        throw new AppError(400, 'MONTH_REQUIRED', 'Indiquez le mois du relevé (AAAA-MM)');
      }
      const doc = await request.tenantTx(async (tx) => {
        if (!(await monthIsOpen(tx, month))) {
          throw new AppError(409, 'MONTH_NOT_OPEN', 'Aucun exercice ouvert ne couvre ce mois');
        }
        return insertDocument(tx, { tenantId, userId, ...file, kind: proof, month });
      });
      return reply.status(201).send(doc);
    }
    const doc = await request.tenantTx(async (tx) => {
      if (file.mime === 'application/xml') {
        // El Fatoora: the import flow checks and stores the invoice; the document points to it.
        const preview = await previewTeif(tx, { tenantId, userId }, file);
        return insertDocument(tx, {
          tenantId,
          userId,
          ...file,
          kind: preview.direction === 'sale' ? 'teif_sale' : 'teif_purchase',
          importId: preview.importId,
        });
      }
      const suggestions =
        file.mime === 'application/pdf' ? await pdfSuggestions(tx, file.content) : {};
      const doc = await insertDocument(tx, {
        tenantId,
        userId,
        ...file,
        kind: 'receipt',
        suggestions,
      });
      return (await withProposals(tx, [doc]))[0]!;
    });
    return reply.status(201).send(doc);
  });

  /** Purchases and bank payments of the current year that no document justifies. */
  app.get(
    '/documents/missing',
    {
      schema: {
        // `today` lets tests fix the date; it is ignored outside tests.
        querystring: z.object({ today: z.string().optional() }),
        response: { 200: z.array(MissingDocumentSchema) },
      },
    },
    async (request) => {
      const asked = request.query.today;
      const today =
        app.config.NODE_ENV === 'test' && asked && isValidIsoDate(asked) ? asked : tunisToday();
      return request.tenantTx(async (tx) => missingDocuments(tx, await yearRange(tx, today)));
    },
  );

  app.get(
    '/documents/:id',
    { schema: { params: IdParams, response: { 200: DocumentSchema } } },
    async (request) =>
      request.tenantTx(
        async (tx) => (await withProposals(tx, [await getDocument(tx, request.params.id)]))[0]!,
      ),
  );

  /** For an El Fatoora document: what confirming it will book (the import preview). */
  app.get('/documents/:id/teif', { schema: { params: IdParams } }, async (request) => {
    const ids = auth(request);
    return request.tenantTx(async (tx) => {
      const file = await documentFile(tx, request.params.id);
      if (file.mime !== 'application/xml') {
        throw new AppError(409, 'NOT_TEIF', 'Ce document n’est pas un fichier El Fatoora');
      }
      return previewTeif(tx, ids, { name: file.name, content: file.content });
    });
  });

  /** The file as received, shown in the browser (inline) for the preview. */
  app.get('/documents/:id/file', { schema: { params: IdParams } }, async (request, reply) => {
    const row = await request.tenantTx((tx) => documentFile(tx, request.params.id));
    const safeName = row.name.replace(/[^\w.\- ]+/g, '_');
    return reply
      .header('content-type', row.mime)
      .header('content-disposition', `inline; filename="${safeName}"`)
      .header('x-content-type-options', 'nosniff')
      .send(row.content);
  });

  app.post(
    '/documents/:id/confirm',
    { schema: { params: IdParams, body: ConfirmBodySchema, response: { 200: DocumentSchema } } },
    async (request) => {
      const { tenantId, userId } = auth(request);
      return request.tenantTx((tx) =>
        confirmDocument(tx, { tenantId, userId }, request.params.id, request.body),
      );
    },
  );

  app.post(
    '/documents/:id/link',
    { schema: { params: IdParams, body: LinkBodySchema, response: { 200: DocumentSchema } } },
    async (request) => {
      const { tenantId, userId } = auth(request);
      return request.tenantTx((tx) =>
        linkDocument(tx, { tenantId, userId }, request.params.id, request.body),
      );
    },
  );

  app.post(
    '/documents/:id/unlink',
    { schema: { params: IdParams, response: { 200: DocumentSchema } } },
    async (request) => {
      const { tenantId, userId } = auth(request);
      return request.tenantTx((tx) => unlinkDocument(tx, { tenantId, userId }, request.params.id));
    },
  );

  /** What the sheet needs to confirm a certificate: its reading, the payer, the candidate sales. */
  app.get(
    '/documents/:id/certificate-proposal',
    { schema: { params: IdParams, response: { 200: CertificateProposalSchema } } },
    async (request) => request.tenantTx((tx) => certificateProposal(tx, request.params.id)),
  );

  /** The owner confirms a certificate (evidence only: nothing is booked). */
  app.post(
    '/documents/:id/confirm-certificate',
    {
      schema: {
        params: IdParams,
        body: ConfirmCertificateInputSchema,
        response: { 201: RsCertificateSchema },
      },
    },
    async (request, reply) => {
      const { tenantId, userId } = auth(request);
      const certificate = await request.tenantTx((tx) =>
        confirmCertificate(tx, { tenantId, userId }, request.params.id, request.body),
      );
      return reply.status(201).send(certificate);
    },
  );

  /** Reads a receipt with the AI model (company setting on, key configured). */
  app.post(
    '/documents/:id/read',
    {
      schema: { params: IdParams },
      config: {
        rateLimit: {
          max: 60,
          timeWindow: '10 minutes',
          hook: 'preHandler',
          keyGenerator: (request: FastifyRequest) =>
            request.auth?.tenantId ? `ai:${request.auth.tenantId}` : request.ip,
        },
      },
    },
    async (request) => {
      const { tenantId, userId } = auth(request);
      if (!app.ai) {
        throw new AppError(
          409,
          'AI_UNAVAILABLE',
          'La lecture automatique n’est pas disponible sur ce serveur',
        );
      }
      const inTenant = <T>(fn: (tx: Tx) => Promise<T>) => request.tenantTx(fn);
      const kind = (await inTenant((tx) => getDocument(tx, request.params.id))).kind;
      if (kind === 'rs_certificate' || kind === 'bank_statement') {
        // A statement is refused inside: it is never read.
        return readCertificateDocument({
          inTenant,
          reader: app.ai,
          ids: { tenantId, userId },
          id: request.params.id,
          models: { main: app.config.AI_MODEL, fallback: app.config.AI_FALLBACK_MODEL },
          today: tunisToday(),
        });
      }
      const { document, reading } = await readDocument({
        inTenant,
        reader: app.ai,
        ids: { tenantId, userId },
        id: request.params.id,
        models: { main: app.config.AI_MODEL, fallback: app.config.AI_FALLBACK_MODEL },
        today: tunisToday(),
      });
      const [withProposal] = await request.tenantTx((tx) => withProposals(tx, [document]));
      return { document: withProposal, reading };
    },
  );

  app.post(
    '/documents/:id/discard',
    { schema: { params: IdParams, response: { 200: DocumentSchema } } },
    async (request) => {
      const ctx = auth(request);
      return request.tenantTx((tx) => setDiscarded(tx, ctx, request.params.id, true));
    },
  );

  app.post(
    '/documents/:id/restore',
    { schema: { params: IdParams, response: { 200: DocumentSchema } } },
    async (request) => {
      const ctx = auth(request);
      return request.tenantTx((tx) => setDiscarded(tx, ctx, request.params.id, false));
    },
  );

  /** Deletes a document and what was read from it, for good, while its month is open. */
  app.delete('/documents/:id', { schema: { params: IdParams } }, async (request, reply) => {
    const ctx = auth(request);
    await request.tenantTx((tx) => deleteDocument(tx, ctx, request.params.id));
    return reply.status(204).send();
  });
}
