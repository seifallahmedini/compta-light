import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { AppError } from '../errors.js';

const PROBLEM = 'application/problem+json';

/** French titles for errors raised by Fastify or its plugins (users read `title`). */
const TITLES: Record<number, string> = {
  400: 'Requête invalide',
  401: 'Connectez-vous pour continuer',
  403: 'Vous n’avez pas accès à cette action',
  404: 'Introuvable',
  405: 'Action non autorisée',
  413: 'Fichier ou requête trop volumineux',
  415: 'Format de fichier non pris en charge',
  429: 'Trop de tentatives : patientez quelques minutes avant de réessayer',
};

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply
        .status(400)
        .type(PROBLEM)
        .send({
          type: 'about:blank',
          title: 'Certains champs sont invalides',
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
        title: status >= 500 ? 'Erreur interne' : (TITLES[status] ?? 'Requête refusée'),
        status,
        // Never echo a database error code (SQLSTATE) to the client.
        code:
          status >= 500 ? 'INTERNAL' : status === 429 ? 'RATE_LIMITED' : (error.code ?? 'ERROR'),
      });
  });

  app.setNotFoundHandler((_request, reply) =>
    reply
      .status(404)
      .type(PROBLEM)
      .send({ type: 'about:blank', title: TITLES[404], status: 404, code: 'NOT_FOUND' }),
  );
}
