import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { LoginInputSchema, MeSchema, SignupInputSchema } from '@compta/domain';
import { AppError, conflict } from '../../errors.js';
import { attemptLimiter } from './attempts.js';
import { authRepo } from './repo.js';
import { auth, requireAuth, SESSION_COOKIE, startSession } from './session.js';

// Used to spend the same time on unknown emails as on wrong passwords.
const DUMMY_HASH = await argon2.hash('dummy-password-for-timing', { type: argon2.argon2id });

/** Per email, across IPs: 5 wrong passwords lock the email for 15 minutes. */
export const loginAttempts = attemptLimiter({ max: 5, windowMs: 15 * 60_000 });

export async function authRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const repo = authRepo(app.db);

  app.post(
    '/auth/signup',
    {
      schema: { body: SignupInputSchema },
      // Each sign-up hashes a password and seeds a whole chart of accounts.
      config: { rateLimit: { max: 5, timeWindow: '10 minutes' } },
    },
    async (request, reply) => {
      const input = request.body;
      if (await repo.findUserByEmail(input.email)) {
        throw conflict('EMAIL_TAKEN', 'Un compte existe déjà avec cette adresse e-mail');
      }
      const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
      const { tenant, user } = await repo.createTenantWithOwner({
        companyName: input.companyName,
        matriculeFiscal: input.matriculeFiscal,
        email: input.email,
        fullName: input.fullName ?? null,
        passwordHash,
      });
      await app.onTenantCreated(tenant.id);
      await startSession(app, reply, user.id, tenant.id);
      return reply.status(201).send({ userId: user.id, tenantId: tenant.id });
    },
  );

  app.post(
    '/auth/login',
    {
      schema: { body: LoginInputSchema },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const { email, password } = request.body;
      const key = `login:${email}`;
      loginAttempts.check(key);
      const user = await repo.findUserByEmail(email);
      const ok = await argon2.verify(user?.passwordHash ?? DUMMY_HASH, password);
      if (!user || !ok) {
        loginAttempts.fail(key);
        throw new AppError(401, 'INVALID_CREDENTIALS', 'E-mail ou mot de passe incorrect');
      }
      loginAttempts.clear(key);
      const [first] = await repo.listMemberships(user.id);
      if (!first) throw new AppError(403, 'NO_MEMBERSHIP', 'Aucune société associée à ce compte');
      await startSession(app, reply, user.id, first.tenantId);
      return { userId: user.id, tenantId: first.tenantId };
    },
  );

  app.post('/auth/logout', async (request, reply) => {
    if (request.auth) await repo.deleteSession(request.auth.sessionId);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.status(204).send();
  });

  app.get(
    '/auth/me',
    { preHandler: requireAuth, schema: { response: { 200: MeSchema } } },
    async (request) => {
      const { userId, tenantId, role } = auth(request);
      const { user, tenant } = await repo.findMe(userId, tenantId);
      const memberships = await repo.listMemberships(userId);
      return {
        user: { id: user!.id, email: user!.email, fullName: user!.fullName },
        tenant: { id: tenant!.id, name: tenant!.name, matriculeFiscal: tenant!.matriculeFiscal },
        role,
        memberships,
      };
    },
  );
}
