import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { CreateFirmInputSchema, FirmRefSchema, FirmSchema } from '@compta/domain';
import { myFirm } from './access.js';
import { conflict } from '../../errors.js';
import { requireUser, user } from '../auth/session.js';
import { firmsRepo } from './repo.js';

export async function firmRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const repo = firmsRepo(app.db);

  app.post(
    '/firms',
    {
      preHandler: requireUser,
      schema: { body: CreateFirmInputSchema, response: { 201: FirmRefSchema } },
    },
    async (request, reply) => {
      const { userId } = user(request);
      if (await repo.membershipOf(userId)) {
        throw conflict('ALREADY_IN_FIRM', 'Vous faites déjà partie d’un cabinet');
      }
      const firm = await repo.create(userId, request.body.name);
      return reply.status(201).send({ id: firm.id, name: firm.name, role: 'admin' as const });
    },
  );

  app.get(
    '/firm',
    { preHandler: requireUser, schema: { response: { 200: FirmSchema } } },
    async (request) => repo.view(await myFirm(app.db, request)),
  );
}
