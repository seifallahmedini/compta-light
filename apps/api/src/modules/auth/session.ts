import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { MemberRole } from '@compta/domain';
import { AppError, forbidden, unauthorized } from '../../errors.js';
import { authRepo } from './repo.js';

export const SESSION_COOKIE = 'sid';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthContext {
  userId: string;
  tenantId: string;
  role: MemberRole;
  sessionId: string;
}

/** Any signed-in session, with or without a company (a firm member may have none open). */
export interface UserContext {
  userId: string;
  sessionId: string;
  tenantId: string | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Set only for sessions inside a company: everything tenant-scoped reads this. */
    auth: AuthContext | null;
    /** Set for every live session, firm-only ones included. */
    session: UserContext | null;
  }
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function startSession(
  app: FastifyInstance,
  reply: FastifyReply,
  userId: string,
  tenantId: string | null,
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
  app.decorateRequest('session', null);
  app.addHook('onRequest', async (request) => {
    const token = request.cookies[SESSION_COOKIE];
    if (!token) return;
    const sessionId = hashToken(token);
    const ctx = await authRepo(app.db).findSessionContext(sessionId);
    if (!ctx) return;
    request.session = { userId: ctx.userId, sessionId, tenantId: ctx.tenantId };
    if (ctx.tenantId && ctx.role) {
      request.auth = { userId: ctx.userId, tenantId: ctx.tenantId, role: ctx.role, sessionId };
    }
  });
}

const noCompany = () => new AppError(409, 'NO_COMPANY', 'Ouvrez un dossier client pour continuer');

/** preHandler for company routes: a firm-only session gets 409 NO_COMPANY, no session 401. */
export async function requireAuth(request: FastifyRequest): Promise<void> {
  if (request.auth) return;
  throw request.session ? noCompany() : unauthorized();
}

/** preHandler for account and firm routes: any live session, with or without a company. */
export async function requireUser(request: FastifyRequest): Promise<void> {
  if (!request.session) throw unauthorized();
}

/** Narrowing helper for handlers behind `requireUser`. */
export function user(request: FastifyRequest): UserContext {
  if (!request.session) throw unauthorized();
  return request.session;
}

/** Narrowing helper for handlers behind `requireAuth`. */
export function auth(request: FastifyRequest): AuthContext {
  if (!request.auth) throw request.session ? noCompany() : unauthorized();
  return request.auth;
}

/** preHandler: only members with one of these roles may call the route (403 otherwise). */
export function requireRole(...roles: MemberRole[]) {
  return async (request: FastifyRequest): Promise<void> => {
    if (!request.auth) throw request.session ? noCompany() : unauthorized();
    if (!roles.includes(request.auth.role)) throw forbidden();
  };
}
