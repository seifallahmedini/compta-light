import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import { authRepo } from '../modules/auth/repo.js';

/**
 * Test-only helpers for Playwright: create a fresh company with an owner in one call.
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
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
    });
    await app.onTenantCreated(tenant.id);
    return reply.status(201).send({ tenantId: tenant.id, userId: user.id, email, password });
  });
}
