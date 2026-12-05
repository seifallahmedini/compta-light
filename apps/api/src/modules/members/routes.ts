import { hashPassword, verifyPassword } from '../auth/password.js';
import { randomBytes } from 'node:crypto';
import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AcceptInvitationSchema,
  CreatedInvitationSchema,
  InvitationInputSchema,
  InvitationPreviewSchema,
  MembersSchema,
  PasswordSchema,
  SwitchTenantSchema,
  type Invitation,
} from '@compta/domain';
import { recordAudit } from '../../audit.js';
import type { Db } from '../../db/client.js';
import {
  firmClients,
  firmMembers,
  invitations,
  memberships,
  tenants,
  users,
} from '../../db/schema/index.js';
import { AppError, conflict, forbidden, notFound } from '../../errors.js';
import {
  auth,
  hashToken,
  requireAuth,
  requireRole,
  requireUser,
  startSession,
  user,
} from '../auth/session.js';
import { authRepo } from '../auth/repo.js';
import { loginAttempts } from '../auth/routes.js';

/** preHandler: the company's owner, or an admin of the firm actively linked to it. */
async function requireOwnerOrFirmAdmin(request: FastifyRequest): Promise<void> {
  const { tenantId, userId, role } = auth(request);
  if (role === 'owner') return;
  const [admin] = await request.server.db
    .select({ firmId: firmClients.firmId })
    .from(firmClients)
    .innerJoin(
      firmMembers,
      and(eq(firmMembers.firmId, firmClients.firmId), eq(firmMembers.userId, userId)),
    )
    .where(
      and(
        eq(firmClients.tenantId, tenantId),
        eq(firmClients.status, 'active'),
        eq(firmMembers.role, 'admin'),
      ),
    );
  if (!admin) throw forbidden();
}

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const gone = () =>
  new AppError(
    410,
    'INVITATION_GONE',
    'Cette invitation n’est plus valable : demandez un nouveau lien à la société',
  );

const toInvitation = (i: typeof invitations.$inferSelect): Invitation => ({
  id: i.id,
  email: i.email,
  role: i.role,
  createdAt: i.createdAt.toISOString(),
  expiresAt: i.expiresAt.toISOString(),
});

/** A pending invitation by its token: unknown → 404; used, revoked or expired → 410. */
async function pendingByToken(db: Db, token: string) {
  const [inv] = await db
    .select()
    .from(invitations)
    .where(eq(invitations.tokenHash, hashToken(token)))
    .limit(1);
  if (!inv) throw notFound('Invitation');
  if (inv.acceptedAt || inv.revokedAt || inv.expiresAt <= new Date()) throw gone();
  return inv;
}

const audit = (
  db: Db,
  e: {
    tenantId: string;
    userId: string;
    action: 'invitation.create' | 'invitation.revoke' | 'member.join' | 'member.remove';
    targetId?: string;
    details: Record<string, unknown>;
  },
) =>
  recordAudit(db, {
    ...e,
    targetType: e.action.startsWith('invitation') ? 'invitation' : 'member',
  });

/**
 * Members and invitations. Users and tokens live outside RLS, so these routes use the system
 * connection and always filter by the session's tenant.
 */
export async function membersRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const db = app.db;
  const repo = authRepo(db);

  app.get(
    '/members',
    { preHandler: requireAuth, schema: { response: { 200: MembersSchema } } },
    async (request) => {
      const { tenantId, role } = auth(request);
      const members = await db
        .select({
          userId: users.id,
          email: users.email,
          fullName: users.fullName,
          role: memberships.role,
          joinedAt: memberships.createdAt,
        })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(eq(memberships.tenantId, tenantId))
        .orderBy(asc(memberships.createdAt));
      const pending =
        role === 'owner'
          ? await db
              .select()
              .from(invitations)
              .where(
                and(
                  eq(invitations.tenantId, tenantId),
                  isNull(invitations.acceptedAt),
                  isNull(invitations.revokedAt),
                  gt(invitations.expiresAt, new Date()),
                ),
              )
              .orderBy(asc(invitations.createdAt))
          : [];
      return {
        members: members.map((m) => ({ ...m, joinedAt: m.joinedAt.toISOString() })),
        invitations: pending.map(toInvitation),
      };
    },
  );

  /** Owner only. The link is returned once; inviting the same email again replaces the link. */
  app.post(
    '/invitations',
    {
      // The gérant, or an admin of the firm that runs this company.
      preHandler: requireOwnerOrFirmAdmin,
      schema: { body: InvitationInputSchema, response: { 201: CreatedInvitationSchema } },
    },
    async (request, reply) => {
      const { tenantId, userId } = auth(request);
      const { email, role } = request.body;
      const [already] = await db
        .select({ userId: users.id })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(and(eq(memberships.tenantId, tenantId), eq(users.email, email)));
      if (already) {
        throw conflict('ALREADY_MEMBER', 'Cette personne a déjà accès à la société');
      }
      const token = randomBytes(32).toString('base64url');
      const created = await db.transaction(async (tx) => {
        await tx
          .update(invitations)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(invitations.tenantId, tenantId),
              eq(invitations.email, email),
              isNull(invitations.acceptedAt),
              isNull(invitations.revokedAt),
            ),
          );
        const [inv] = await tx
          .insert(invitations)
          .values({
            tenantId,
            email,
            role,
            tokenHash: hashToken(token),
            createdBy: userId,
            expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
          })
          .returning();
        await audit(tx as unknown as Db, {
          tenantId,
          userId,
          action: 'invitation.create',
          targetId: inv!.id,
          details: { email, role },
        });
        return inv!;
      });
      const link = `${app.config.WEB_ORIGIN}/invitation/${token}`;
      return reply.status(201).send({ ...toInvitation(created), link });
    },
  );

  app.delete(
    '/invitations/:id',
    { preHandler: requireRole('owner'), schema: { params: z.object({ id: z.string().uuid() }) } },
    async (request, reply) => {
      const { tenantId, userId } = auth(request);
      const [inv] = await db
        .update(invitations)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(invitations.id, request.params.id),
            eq(invitations.tenantId, tenantId),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        )
        .returning();
      if (!inv) throw notFound('Invitation');
      await audit(db, {
        tenantId,
        userId,
        action: 'invitation.revoke',
        targetId: inv.id,
        details: { email: inv.email },
      });
      return reply.status(204).send();
    },
  );

  /** Owner only. An owner can't remove themselves, so a company always keeps an owner. */
  app.delete(
    '/members/:userId',
    {
      preHandler: requireRole('owner'),
      schema: { params: z.object({ userId: z.string().uuid() }) },
    },
    async (request, reply) => {
      const { tenantId, userId } = auth(request);
      if (request.params.userId === userId) {
        throw conflict('CANNOT_REMOVE_SELF', 'Vous ne pouvez pas retirer votre propre accès');
      }
      await db.transaction(async (tx) => {
        const [removed] = await tx
          .delete(memberships)
          .where(
            and(eq(memberships.tenantId, tenantId), eq(memberships.userId, request.params.userId)),
          )
          .returning();
        if (!removed) throw notFound('Membre');
        const [person] = await tx
          .select({ email: users.email, fullName: users.fullName })
          .from(users)
          .where(eq(users.id, request.params.userId));
        // Their open sessions on this company end now.
        await tx.execute(
          sql`delete from sessions where user_id = ${request.params.userId} and tenant_id = ${tenantId}`,
        );
        await audit(tx as unknown as Db, {
          tenantId,
          userId,
          action: 'member.remove',
          targetId: request.params.userId,
          details: { role: removed.role, email: person?.email, name: person?.fullName },
        });
      });
      return reply.status(204).send();
    },
  );

  /** Public: what the invited person sees before accepting. */
  app.get(
    '/invitations/:token',
    {
      schema: {
        params: z.object({ token: z.string().min(20).max(100) }),
        response: { 200: InvitationPreviewSchema },
      },
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (request) => {
      const inv = await pendingByToken(db, request.params.token);
      const [tenant] = await db.select().from(tenants).where(eq(tenants.id, inv.tenantId));
      const [inviter] = await db.select().from(users).where(eq(users.id, inv.createdBy));
      const existing = await repo.findUserByEmail(inv.email);
      return {
        companyName: tenant!.name,
        email: inv.email,
        role: inv.role,
        invitedBy: inviter?.fullName || inviter?.email || '',
        existingUser: Boolean(existing),
      };
    },
  );

  /**
   * Public: accepts the invitation. A new person sets a password (sign-up rules); someone who
   * already has an account confirms with their password. Either way they are signed in to the
   * inviting company.
   */
  app.post(
    '/invitations/:token/accept',
    {
      schema: {
        params: z.object({ token: z.string().min(20).max(100) }),
        body: AcceptInvitationSchema,
      },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const inv = await pendingByToken(db, request.params.token);
      const { password, fullName } = request.body;
      let user = await repo.findUserByEmail(inv.email);
      if (user) {
        // Counted per account, like the login: the accept form is another way to guess it.
        loginAttempts.check(inv.email, request.ip);
        if (!(await verifyPassword(user.passwordHash, password))) {
          loginAttempts.fail(inv.email, request.ip);
          throw new AppError(401, 'INVALID_CREDENTIALS', 'Mot de passe incorrect');
        }
        loginAttempts.clear(inv.email, request.ip);
      } else {
        const checked = PasswordSchema.safeParse(password);
        if (!checked.success) {
          throw new AppError(400, 'WEAK_PASSWORD', checked.error.issues[0]!.message);
        }
      }
      const passwordHash = user ? null : await hashPassword(password);

      const joined = await db.transaction(async (tx) => {
        // Claim the token first: a second accept (double click, replay) finds it used.
        const [claimed] = await tx
          .update(invitations)
          .set({ acceptedAt: new Date() })
          .where(
            and(
              eq(invitations.id, inv.id),
              isNull(invitations.acceptedAt),
              isNull(invitations.revokedAt),
              gt(invitations.expiresAt, new Date()),
            ),
          )
          .returning();
        if (!claimed) throw gone();
        if (!user) {
          [user] = await tx
            .insert(users)
            .values({ email: inv.email, fullName: fullName || null, passwordHash: passwordHash! })
            .returning();
        }
        await tx
          .update(invitations)
          .set({ acceptedBy: user!.id })
          .where(eq(invitations.id, inv.id));
        await tx
          .insert(memberships)
          .values({ tenantId: inv.tenantId, userId: user!.id, role: inv.role })
          .onConflictDoNothing();
        await audit(tx as unknown as Db, {
          tenantId: inv.tenantId,
          userId: user!.id,
          action: 'member.join',
          targetId: user!.id,
          details: { email: inv.email, role: inv.role, invitationId: inv.id },
        });
        return user!;
      });

      if (request.session) await repo.deleteSession(request.session.sessionId);
      await startSession(app, reply, joined.id, inv.tenantId);
      return { userId: joined.id, tenantId: inv.tenantId };
    },
  );

  /** Switches the session to another company the user belongs to. */
  app.post(
    '/auth/switch',
    { preHandler: requireUser, schema: { body: SwitchTenantSchema } },
    async (request, reply) => {
      const { userId, sessionId } = user(request);
      const target = (await repo.listMemberships(userId)).find(
        (m) => m.tenantId === request.body.tenantId,
      );
      if (!target) throw notFound('Société');
      await repo.deleteSession(sessionId);
      await startSession(app, reply, userId, target.tenantId);
      return { tenantId: target.tenantId };
    },
  );
}
