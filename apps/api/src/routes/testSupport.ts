import { hashPassword } from '../modules/auth/password.js';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { authRepo } from '../modules/auth/repo.js';
import { startSession } from '../modules/auth/session.js';

/**
 * Test-only helpers for Playwright: create a fresh company with an owner, signed in, in one call.
 * Registered only when NODE_ENV === 'test' (see app.ts).
 */
export async function testSupportRoutes(app: FastifyInstance): Promise<void> {
  app.post('/__test/tenants', async (_request, reply) => {
    const suffix = randomUUID().slice(0, 8);
    const email = `e2e-${suffix}@test.tn`;
    const password = 'correct-horse-battery';
    const { tenant, user } = await authRepo(app.db).createTenantWithOwner({
      companyName: `Société E2E ${suffix}`,
      matriculeFiscal: `${suffix.toUpperCase()}/M/A/000`,
      email,
      fullName: 'Utilisateur E2E',
      passwordHash: await hashPassword(password),
    });
    await app.onTenantCreated(tenant.id);
    // Signed in at once: going through /auth/login would hit its rate limit in a full e2e run.
    await startSession(app, reply, user.id, tenant.id);
    return reply.status(201).send({ tenantId: tenant.id, userId: user.id, email, password });
  });

  /** Merges values into a document's suggestions, as a reading would (e2e: a USD invoice). */
  app.post<{ Params: { id: string }; Body: Record<string, unknown> }>(
    '/__test/documents/:id/suggestions',
    async (request, reply) => {
      await app.db.execute(
        sql`update documents set suggestions = suggestions || ${JSON.stringify(request.body)}::jsonb
            where id = ${request.params.id}`,
      );
      return reply.status(204).send();
    },
  );
}
