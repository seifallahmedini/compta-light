import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { DOCUMENT_MAX_BYTES, DocumentListQuerySchema, DocumentSchema } from '@compta/domain';
import { AppError } from '../../errors.js';
import { auth, requireAuth } from '../auth/session.js';
import {
  documentFile,
  getDocument,
  insertDocument,
  listDocuments,
  setDiscarded,
  sniff,
} from './repo.js';

const IdParams = z.object({ id: z.string().uuid() });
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
    async (request) => request.tenantTx((tx) => listDocuments(tx, request.query.status)),
  );

  /** One file (field "file"): stored in the inbox. */
  app.post('/documents', async (request, reply) => {
    const { tenantId, userId } = auth(request);
    const file = await readUpload(request);
    if (file.mime === 'application/xml') {
      throw new AppError(415, 'UNSUPPORTED_MEDIA', TYPES_MESSAGE);
    }
    const doc = await request.tenantTx((tx) =>
      insertDocument(tx, { tenantId, userId, ...file, kind: 'receipt' }),
    );
    return reply.status(201).send(doc);
  });

  app.get(
    '/documents/:id',
    { schema: { params: IdParams, response: { 200: DocumentSchema } } },
    async (request) => request.tenantTx((tx) => getDocument(tx, request.params.id)),
  );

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
}
