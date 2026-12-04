import type { FastifyInstance, FastifyRequest } from 'fastify';
import { withTenant, type Tx } from '../db/withTenant.js';
import { auth } from '../modules/auth/session.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Runs `fn` in a tenant-scoped transaction for the signed-in user's current company. */
    tenantTx: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;
  }
}

export function registerTenantContext(app: FastifyInstance): void {
  app.decorateRequest('tenantTx', function <T>(this: FastifyRequest, fn: (tx: Tx) => Promise<T>) {
    return withTenant(app.db, auth(this).tenantId, fn);
  });
}
