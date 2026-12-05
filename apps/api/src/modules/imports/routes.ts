import multipart from '@fastify/multipart';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { imports } from '../../db/schema/index.js';
import { AppError, notFound } from '../../errors.js';
import { auth, requireAuth } from '../auth/session.js';
import {
  BANK_MAX_BYTES,
  confirmBank,
  listBankAccounts,
  listBankLines,
  previewBank,
} from './bank.js';
import { confirmTeif, discardTeif, listImports, previewTeif } from './teif.js';

const IdParams = z.object({ id: z.string().uuid() });
const ConfirmBody = z.object({
  accountId: z.string().uuid().nullish(),
  rememberAccount: z.boolean().optional(),
  post: z.boolean().optional(),
});
const XML_TYPES = new Set(['text/xml', 'application/xml', 'application/octet-stream']);
const PDF_TYPES = new Set(['application/pdf', 'application/octet-stream']);
const BankConfirmBody = z.object({
  accountId: z.string().uuid().nullish(),
  name: z.string().trim().max(80).nullish(),
});
const ListQuery = z.object({ kind: z.enum(['teif', 'bank']).optional() });

/** Reads the single uploaded file, refusing other types and oversized files. */
async function readUpload(
  request: import('fastify').FastifyRequest,
  accept: { ext: RegExp; types: Set<string>; message: string; maxBytes: number },
) {
  if (!request.isMultipart()) throw new AppError(415, 'UNSUPPORTED_MEDIA', accept.message);
  const file = await request.file();
  if (!file) throw new AppError(400, 'FILE_MISSING', 'Aucun fichier reçu');
  if (!accept.ext.test(file.filename) || !accept.types.has(file.mimetype)) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA', accept.message);
  }
  const content = await file.toBuffer().catch((e: { code?: string }) => {
    if (e.code === 'FST_REQ_FILE_TOO_LARGE')
      throw new AppError(413, 'FILE_TOO_LARGE', 'Fichier trop volumineux');
    throw e;
  });
  if (content.length > accept.maxBytes) {
    throw new AppError(
      413,
      'FILE_TOO_LARGE',
      `Fichier trop volumineux (${accept.maxBytes / 1024 / 1024} Mo au plus)`,
    );
  }
  return { name: file.filename, content };
}

export async function importsRoutes(fastify: FastifyInstance): Promise<void> {
  // The largest accepted file (bank statements); each route checks its own limit.
  await fastify.register(multipart, { limits: { fileSize: BANK_MAX_BYTES, files: 1, fields: 0 } });
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);

  /** Upload one TEIF file (field "file"): stored as pending, answered with a preview. */
  app.post('/imports/teif', async (request, reply) => {
    const file = await readUpload(request, {
      ext: /\.xml$/i,
      types: XML_TYPES,
      message: 'Seuls les fichiers XML El Fatoora (.xml) sont acceptés',
      maxBytes: 2 * 1024 * 1024,
    });
    const { tenantId, userId } = auth(request);
    const preview = await request.tenantTx((tx) => previewTeif(tx, { tenantId, userId }, file));
    return reply.status(201).send(preview);
  });

  /** Upload a bank statement (PDF): read and checked, answered with a preview. */
  app.post('/imports/bank', async (request, reply) => {
    const file = await readUpload(request, {
      ext: /\.pdf$/i,
      types: PDF_TYPES,
      message: 'Déposez le relevé de compte au format PDF',
      maxBytes: BANK_MAX_BYTES,
    });
    const { tenantId, userId } = auth(request);
    const preview = await request.tenantTx((tx) => previewBank(tx, { tenantId, userId }, file));
    return reply.status(201).send(preview);
  });

  app.post(
    '/imports/:id/confirm-bank',
    { schema: { params: IdParams, body: BankConfirmBody } },
    async (request, reply) => {
      const { tenantId, userId } = auth(request);
      const result = await request.tenantTx((tx) =>
        confirmBank(tx, { tenantId, userId }, request.params.id, request.body),
      );
      return reply.status(201).send(result);
    },
  );

  app.get('/bank-accounts', async (request) => request.tenantTx((tx) => listBankAccounts(tx)));
  app.get('/bank-accounts/:id/lines', { schema: { params: IdParams } }, async (request) =>
    request.tenantTx((tx) => listBankLines(tx, request.params.id)),
  );

  app.post(
    '/imports/:id/confirm',
    { schema: { params: IdParams, body: ConfirmBody } },
    async (request, reply) => {
      const { tenantId, userId } = auth(request);
      const result = await request.tenantTx((tx) =>
        confirmTeif(tx, { tenantId, userId }, request.params.id, request.body),
      );
      return reply.status(201).send(result);
    },
  );

  app.delete('/imports/:id', { schema: { params: IdParams } }, async (request, reply) => {
    const { tenantId, userId } = auth(request);
    await request.tenantTx((tx) => discardTeif(tx, request.params.id, { tenantId, userId }));
    return reply.status(204).send();
  });

  app.get('/imports', { schema: { querystring: ListQuery } }, async (request) =>
    request.tenantTx((tx) => listImports(tx, request.query.kind)),
  );

  /** The original file, as received. */
  app.get('/imports/:id/file', { schema: { params: IdParams } }, async (request, reply) => {
    const [row] = await request.tenantTx((tx) =>
      tx
        .select({ name: imports.originalName, content: imports.content })
        .from(imports)
        .where(and(eq(imports.id, request.params.id))),
    );
    if (!row) throw notFound('Import');
    const safeName = row.name.replace(/[^\w.\- ]+/g, '_');
    return reply
      .header('content-type', 'application/xml')
      .header('content-disposition', `attachment; filename="${safeName}"`)
      .send(row.content);
  });
}
