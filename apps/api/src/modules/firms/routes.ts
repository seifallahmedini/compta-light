import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { CreateFirmInputSchema, FirmRefSchema, FirmSchema, type FirmRef } from '@compta/domain';
import { AppError, conflict, notFound } from '../../errors.js';
import { auth, requireAuth } from '../auth/session.js';
import { firmsRepo } from './repo.js';

export async function firmRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const repo = firmsRepo(app.db);

  /** The signed-in user's firm, or 404; with `admin`, 403 for collaborators. */
  const myFirm = async (request: FastifyRequest, admin = false): Promise<FirmRef> => {
    const firm = await repo.membershipOf(auth(request).userId);
    if (!firm) throw notFound('Cabinet');
    if (admin && firm.role !== 'admin') {
      throw new AppError(403, 'FORBIDDEN', 'Réservé aux administrateurs du cabinet');
    }
    return firm;
  };

  app.post(
    '/firms',
    {
      preHandler: requireAuth,
      schema: { body: CreateFirmInputSchema, response: { 201: FirmRefSchema } },
    },
    async (request, reply) => {
      const { userId } = auth(request);
      if (await repo.membershipOf(userId)) {
        throw conflict('ALREADY_IN_FIRM', 'Vous faites déjà partie d’un cabinet');
      }
      const firm = await repo.create(userId, request.body.name);
      return reply.status(201).send({ id: firm.id, name: firm.name, role: 'admin' as const });
    },
  );

  app.get(
    '/firm',
    { preHandler: requireAuth, schema: { response: { 200: FirmSchema } } },
    async (request) => repo.view(await myFirm(request)),
  );

  app.decorate('myFirm', myFirm);
}

declare module 'fastify' {
  interface FastifyInstance {
    myFirm: (request: FastifyRequest, admin?: boolean) => Promise<FirmRef>;
  }
}
