import multipart from '@fastify/multipart';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { imports } from '../../db/schema/index.js';
import { AppError, notFound } from '../../errors.js';
import { auth, requireAuth } from '../auth/session.js';
import { confirmTeif, discardTeif, listImports, previewTeif, TEIF_MAX_BYTES } from './teif.js';

const IdParams = z.object({ id: z.string().uuid() });
const ConfirmBody = z.object({
  accountId: z.string().uuid().nullish(),
  rememberAccount: z.boolean().optional(),
  post: z.boolean().optional(),
});
const XML_TYPES = new Set(['text/xml', 'application/xml', 'application/octet-stream']);

export async function importsRoutes(fastify: FastifyInstance): Promise<void> {
  await fastify.register(multipart, { limits: { fileSize: TEIF_MAX_BYTES, files: 1, fields: 0 } });
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);

  /** Upload one TEIF file (field "file"): stored as pending, answered with a preview. */
  app.post('/imports/teif', async (request, reply) => {
    if (!request.isMultipart())
      throw new AppError(415, 'UNSUPPORTED_MEDIA', 'Envoyez le fichier XML de la facture');
    const file = await request.file();
    if (!file) throw new AppError(400, 'FILE_MISSING', 'Aucun fichier reçu');
    if (!/\.xml$/i.test(file.filename) || !XML_TYPES.has(file.mimetype)) {
      throw new AppError(415, 'NOT_XML', 'Seuls les fichiers XML El Fatoora (.xml) sont acceptés');
    }
    const content = await file.toBuffer().catch((e: { code?: string }) => {
      if (e.code === 'FST_REQ_FILE_TOO_LARGE') {
        throw new AppError(413, 'FILE_TOO_LARGE', 'Fichier trop volumineux (2 Mo au plus)');
      }
      throw e;
    });
    const { tenantId, userId } = auth(request);
    const preview = await request.tenantTx((tx) =>
      previewTeif(tx, { tenantId, userId }, { name: file.filename, content }),
    );
    return reply.status(201).send(preview);
  });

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
    await request.tenantTx((tx) => discardTeif(tx, request.params.id));
    return reply.status(204).send();
  });

  app.get('/imports', async (request) => request.tenantTx((tx) => listImports(tx)));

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
