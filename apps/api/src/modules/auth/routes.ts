import { hashPassword, verifyPassword } from './password.js';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { LoginInputSchema, MeSchema, SignupInputSchema } from '@compta/domain';
import { AppError, conflict } from '../../errors.js';
import { attemptLimiter } from './attempts.js';
import { firmsRepo } from '../firms/repo.js';
import { authRepo } from './repo.js';
import { requireUser, SESSION_COOKIE, startSession, user as sessionUser } from './session.js';

// Used to spend the same time on unknown emails as on wrong passwords.
const DUMMY_HASH = await hashPassword('dummy-password-for-timing');

/**
 * Wrong passwords, counted per account: 5 from one address lock that address out of the account
 * for 15 minutes; 50 from anywhere lock the account itself (a guess spread over many IPs). A
 * stranger can't lock someone out of their account from a single address.
 */
const perAddress = attemptLimiter({ max: 5, windowMs: 15 * 60_000 });
const perAccount = attemptLimiter({ max: 50, windowMs: 15 * 60_000 });
export const loginAttempts = {
  check(email: string, ip: string) {
    perAddress.check(`${email}|${ip}`);
    perAccount.check(email);
  },
  fail(email: string, ip: string) {
    perAddress.fail(`${email}|${ip}`);
    perAccount.fail(email);
  },
  clear(email: string, ip: string) {
    perAddress.clear(`${email}|${ip}`);
  },
};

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
      const passwordHash = await hashPassword(input.password);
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
      loginAttempts.check(email, request.ip);
      const user = await repo.findUserByEmail(email);
      const ok = await verifyPassword(user?.passwordHash ?? DUMMY_HASH, password);
      if (!user || !ok) {
        loginAttempts.fail(email, request.ip);
        throw new AppError(401, 'INVALID_CREDENTIALS', 'E-mail ou mot de passe incorrect');
      }
      loginAttempts.clear(email, request.ip);
      const [first] = await repo.listMemberships(user.id);
      if (!first) {
        // A firm member without any client file yet signs in to the firm only.
        if (await firmsRepo(app.db).membershipOf(user.id)) {
          await startSession(app, reply, user.id, null);
          return { userId: user.id, tenantId: null };
        }
        throw new AppError(403, 'NO_MEMBERSHIP', 'Aucune société associée à ce compte');
      }
      await startSession(app, reply, user.id, first.tenantId);
      return { userId: user.id, tenantId: first.tenantId };
    },
  );

  app.post('/auth/logout', async (request, reply) => {
    if (request.session) await repo.deleteSession(request.session.sessionId);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.status(204).send();
  });

  app.get(
    '/auth/me',
    { preHandler: requireUser, schema: { response: { 200: MeSchema } } },
    async (request) => {
      const { userId, tenantId } = sessionUser(request);
      const { user: me, tenant } = await repo.findMe(userId, tenantId);
      const memberships = await repo.listMemberships(userId);
      return {
        user: { id: me!.id, email: me!.email, fullName: me!.fullName },
        tenant: tenant
          ? { id: tenant.id, name: tenant.name, matriculeFiscal: tenant.matriculeFiscal }
          : null,
        role: request.auth?.role ?? null,
        memberships,
        firm: await firmsRepo(app.db).membershipOf(userId),
      };
    },
  );
}
