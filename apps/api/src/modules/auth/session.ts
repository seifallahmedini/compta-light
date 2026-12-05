import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { MemberRole } from '@compta/domain';
import { forbidden, unauthorized } from '../../errors.js';
import { authRepo } from './repo.js';

export const SESSION_COOKIE = 'sid';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthContext {
  userId: string;
  tenantId: string;
  role: MemberRole;
  sessionId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function startSession(
  app: FastifyInstance,
  reply: FastifyReply,
  userId: string,
  tenantId: string,
): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await authRepo(app.db).createSession(hashToken(token), userId, tenantId, expiresAt);
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: app.config.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
  });
}

export function registerSessionHook(app: FastifyInstance): void {
  app.decorateRequest('auth', null);
  app.addHook('onRequest', async (request) => {
    const token = request.cookies[SESSION_COOKIE];
    if (!token) return;
    const sessionId = hashToken(token);
    const ctx = await authRepo(app.db).findSessionContext(sessionId);
    if (ctx) request.auth = { ...ctx, sessionId };
  });
}

export async function requireAuth(request: FastifyRequest): Promise<void> {
  if (!request.auth) throw unauthorized();
}

/** Narrowing helper for handlers behind `requireAuth`. */
export function auth(request: FastifyRequest): AuthContext {
  if (!request.auth) throw unauthorized();
  return request.auth;
}

/** preHandler: only members with one of these roles may call the route (403 otherwise). */
export function requireRole(...roles: MemberRole[]) {
  return async (request: FastifyRequest): Promise<void> => {
    if (!request.auth) throw unauthorized();
    if (!roles.includes(request.auth.role)) throw forbidden();
  };
}
