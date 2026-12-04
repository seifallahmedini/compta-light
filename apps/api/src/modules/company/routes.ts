import type { FastifyInstance } from 'fastify';
import { tenants } from '../../db/schema/index.js';
import { requireAuth } from '../auth/session.js';

export async function companyRoutes(app: FastifyInstance): Promise<void> {
  /** The current company. Reads `tenants` without a WHERE clause: RLS returns only the caller's row. */
  app.get('/company', { preHandler: requireAuth }, async (request) =>
    request.tenantTx(async (tx) => {
      const rows = await tx
        .select({ id: tenants.id, name: tenants.name, matriculeFiscal: tenants.matriculeFiscal })
        .from(tenants);
      return rows[0];
    }),
  );
}
