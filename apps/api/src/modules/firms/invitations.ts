import { randomBytes } from 'node:crypto';
import { and, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AcceptInvitationSchema,
  CreatedFirmInvitationSchema,
  FirmInvitationInputSchema,
  FirmInvitationPreviewSchema,
  PasswordSchema,
} from '@compta/domain';
import { recordAudit } from '../../audit.js';
import type { Db } from '../../db/client.js';
import {
  firmClients,
  firmInvitations,
  firmMembers,
  firms,
  memberships,
  sessions,
  users,
} from '../../db/schema/index.js';
import { AppError, conflict, notFound } from '../../errors.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { authRepo } from '../auth/repo.js';
import { loginAttempts } from '../auth/routes.js';
import { hashToken, requireUser, startSession, user } from '../auth/session.js';
import { INVITATION_TTL_MS } from '../members/routes.js';
import { myFirm } from './access.js';
import { firmsRepo } from './repo.js';

const gone = () =>
  new AppError(
    410,
    'INVITATION_GONE',
    'Cette invitation n’est plus valable : demandez un nouveau lien au cabinet',
  );

async function pendingByToken(db: Db, token: string) {
  const [inv] = await db
    .select({ inv: firmInvitations, firmName: firms.name })
    .from(firmInvitations)
    .innerJoin(firms, eq(firms.id, firmInvitations.firmId))
    .where(eq(firmInvitations.tokenHash, hashToken(token)))
    .limit(1);
  if (!inv) throw notFound('Invitation');
  const i = inv.inv;
  if (i.acceptedAt || i.revokedAt || i.expiresAt <= new Date()) throw gone();
  return inv;
}

/**
 * Removes a firm member's access to every client of the firm: memberships, the sessions open on
 * those companies, and one audit event per company. In the caller's transaction.
 */
export async function revokeClientAccess(
  tx: Db,
  e: { firmId: string; userId: string; by: string; tenantIds?: string[] },
) {
  const clientIds =
    e.tenantIds ??
    (
      await tx
        .select({ tenantId: firmClients.tenantId })
        .from(firmClients)
        .where(and(eq(firmClients.firmId, e.firmId), eq(firmClients.status, 'active')))
    ).map((c) => c.tenantId);
  if (clientIds.length === 0) return;
  const removed = await tx
    .delete(memberships)
    .where(and(eq(memberships.userId, e.userId), inArray(memberships.tenantId, clientIds)))
    .returning({ tenantId: memberships.tenantId });
  await tx
    .delete(sessions)
    .where(and(eq(sessions.userId, e.userId), inArray(sessions.tenantId, clientIds)));
  const [who] = await tx
    .select({ email: users.email, fullName: users.fullName })
    .from(users)
    .where(eq(users.id, e.userId));
  for (const r of removed) {
    await recordAudit(tx, {
      tenantId: r.tenantId,
      userId: e.by,
      action: 'firm.access_revoked',
      targetType: 'member',
      targetId: e.userId,
      details: { email: who?.email, name: who?.fullName },
    });
  }
}

export async function firmInvitationRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const db = app.db;
  const repo = firmsRepo(db);
  const auth = authRepo(db);

  app.post(
    '/firm/invitations',
    {
      preHandler: requireUser,
      schema: { body: FirmInvitationInputSchema, response: { 201: CreatedFirmInvitationSchema } },
    },
    async (request, reply) => {
      const firm = await myFirm(db, request, true);
      const { userId } = user(request);
      const { email } = request.body;
      const [already] = await db
        .select({ userId: firmMembers.userId })
        .from(firmMembers)
        .innerJoin(users, eq(users.id, firmMembers.userId))
        .where(and(eq(firmMembers.firmId, firm.id), eq(users.email, email)));
      if (already) throw conflict('ALREADY_MEMBER', 'Cette personne fait déjà partie du cabinet');
      const token = randomBytes(32).toString('base64url');
      const created = await db.transaction(async (tx) => {
        await tx
          .update(firmInvitations)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(firmInvitations.firmId, firm.id),
              eq(firmInvitations.email, email),
              isNull(firmInvitations.acceptedAt),
              isNull(firmInvitations.revokedAt),
            ),
          );
        const [inv] = await tx
          .insert(firmInvitations)
          .values({
            firmId: firm.id,
            email,
            tokenHash: hashToken(token),
            createdBy: userId,
            expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
          })
          .returning();
        return inv!;
      });
      return reply.status(201).send({
        id: created.id,
        email: created.email,
        createdAt: created.createdAt.toISOString(),
        expiresAt: created.expiresAt.toISOString(),
        link: `${app.config.WEB_ORIGIN}/invitation-cabinet/${token}`,
      });
    },
  );

  app.delete(
    '/firm/invitations/:id',
    { preHandler: requireUser, schema: { params: z.object({ id: z.string().uuid() }) } },
    async (request, reply) => {
      const firm = await myFirm(db, request, true);
      const [revoked] = await db
        .update(firmInvitations)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(firmInvitations.id, request.params.id),
            eq(firmInvitations.firmId, firm.id),
            isNull(firmInvitations.acceptedAt),
            isNull(firmInvitations.revokedAt),
          ),
        )
        .returning();
      if (!revoked) throw notFound('Invitation');
      return reply.status(204).send();
    },
  );

  app.get(
    '/firm-invitations/:token',
    {
      schema: {
        params: z.object({ token: z.string().min(20).max(100) }),
        response: { 200: FirmInvitationPreviewSchema },
      },
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (request) => {
      const { inv, firmName } = await pendingByToken(db, request.params.token);
      const [inviter] = await db.select().from(users).where(eq(users.id, inv.createdBy));
      return {
        firmName,
        email: inv.email,
        invitedBy: inviter?.fullName || inviter?.email || '',
        existingUser: Boolean(await auth.findUserByEmail(inv.email)),
      };
    },
  );

  /** Public: joins the firm as a collaborator (new account, or an existing one with its password). */
  app.post(
    '/firm-invitations/:token/accept',
    {
      schema: {
        params: z.object({ token: z.string().min(20).max(100) }),
        body: AcceptInvitationSchema,
      },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const { inv } = await pendingByToken(db, request.params.token);
      const { password, fullName } = request.body;
      let account = await auth.findUserByEmail(inv.email);
      if (account) {
        loginAttempts.check(inv.email, request.ip);
        if (!(await verifyPassword(account.passwordHash, password))) {
          loginAttempts.fail(inv.email, request.ip);
          throw new AppError(401, 'INVALID_CREDENTIALS', 'Mot de passe incorrect');
        }
        loginAttempts.clear(inv.email, request.ip);
        if (await repo.membershipOf(account.id)) {
          throw conflict('ALREADY_IN_FIRM', 'Ce compte fait déjà partie d’un cabinet');
        }
      } else {
        const checked = PasswordSchema.safeParse(password);
        if (!checked.success) {
          throw new AppError(400, 'WEAK_PASSWORD', checked.error.issues[0]!.message);
        }
      }
      const passwordHash = account ? null : await hashPassword(password);

      const joined = await db.transaction(async (tx) => {
        const [claimed] = await tx
          .update(firmInvitations)
          .set({ acceptedAt: new Date() })
          .where(
            and(
              eq(firmInvitations.id, inv.id),
              isNull(firmInvitations.acceptedAt),
              isNull(firmInvitations.revokedAt),
              gt(firmInvitations.expiresAt, new Date()),
            ),
          )
          .returning();
        if (!claimed) throw gone();
        if (!account) {
          [account] = await tx
            .insert(users)
            .values({ email: inv.email, fullName: fullName || null, passwordHash: passwordHash! })
            .returning();
        }
        await tx
          .update(firmInvitations)
          .set({ acceptedBy: account!.id })
          .where(eq(firmInvitations.id, inv.id));
        await tx
          .insert(firmMembers)
          .values({ firmId: inv.firmId, userId: account!.id, role: 'collaborator' });
        return account!;
      });

      // Their own company if they have one, otherwise the firm only.
      const [first] = await auth.listMemberships(joined.id);
      if (request.session) await auth.deleteSession(request.session.sessionId);
      await startSession(app, reply, joined.id, first?.tenantId ?? null);
      return { userId: joined.id, tenantId: first?.tenantId ?? null };
    },
  );

  app.delete(
    '/firm/members/:userId',
    { preHandler: requireUser, schema: { params: z.object({ userId: z.string().uuid() }) } },
    async (request, reply) => {
      const firm = await myFirm(db, request, true);
      const { userId: me } = user(request);
      if (request.params.userId === me) {
        throw conflict('LAST_ADMIN', 'Le cabinet garde toujours au moins un administrateur');
      }
      await db.transaction(async (tx) => {
        const [removed] = await tx
          .delete(firmMembers)
          .where(
            and(eq(firmMembers.firmId, firm.id), eq(firmMembers.userId, request.params.userId)),
          )
          .returning();
        if (!removed) throw notFound('Collaborateur');
        await revokeClientAccess(tx as unknown as Db, {
          firmId: firm.id,
          userId: removed.userId,
          by: me,
        });
        // Firm-only sessions end with the firm membership.
        await tx
          .delete(sessions)
          .where(and(eq(sessions.userId, removed.userId), isNull(sessions.tenantId)));
      });
      return reply.status(204).send();
    },
  );
}
