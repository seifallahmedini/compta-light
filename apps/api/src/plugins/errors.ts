import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { AppError } from '../errors.js';

const PROBLEM = 'application/problem+json';

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply
        .status(400)
        .type(PROBLEM)
        .send({
          type: 'about:blank',
          title: 'Validation failed',
          status: 400,
          code: 'VALIDATION',
          errors: error.validation.map((v) => ({
            path: v.instancePath.replace(/^\//, '').replaceAll('/', '.'),
            message: v.message ?? 'Invalide',
          })),
        });
    }
    if (error instanceof AppError) {
      return reply.status(error.status).type(PROBLEM).send({
        type: 'about:blank',
        title: error.message,
        status: error.status,
        code: error.code,
        details: error.details,
      });
    }
    const status = error.statusCode && error.statusCode < 500 ? error.statusCode : 500;
    if (status >= 500) request.log.error({ err: error }, 'Unhandled error');
    return reply
      .status(status)
      .type(PROBLEM)
      .send({
        type: 'about:blank',
        title: status >= 500 ? 'Erreur interne' : error.message,
        status,
        code: error.code ?? 'ERROR',
      });
  });

  app.setNotFoundHandler((_request, reply) =>
    reply
      .status(404)
      .type(PROBLEM)
      .send({ type: 'about:blank', title: 'Not found', status: 404, code: 'NOT_FOUND' }),
  );
}
