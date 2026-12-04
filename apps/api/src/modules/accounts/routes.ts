import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AccountSchema,
  CreateAccountInputSchema,
  SetSystemAccountInputSchema,
  SystemAccountSchema,
  UpdateAccountInputSchema,
  validateChildCode,
} from '@compta/domain';
import { AppError, conflict, notFound } from '../../errors.js';
import { CHECK_VIOLATION, pgErrorCode, UNIQUE_VIOLATION } from '../../db/pgError.js';
import { auth, requireAuth } from '../auth/session.js';
import { accountsRepo } from './repo.js';

const IdParams = z.object({ id: z.string().uuid() });

const CHILD_CODE_MESSAGES = {
  NOT_DIGITS: 'Le numéro ne contient que des chiffres',
  BAD_LENGTH: 'Le numéro compte de 2 à 10 chiffres',
  INVALID_CLASS: 'La classe doit être comprise entre 1 et 7',
  NOT_UNDER_PARENT: 'Le numéro doit commencer par celui du compte parent et être plus long',
} as const;

export async function accountsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);

  app.get('/accounts', { schema: { response: { 200: z.array(AccountSchema) } } }, async (request) =>
    request.tenantTx((tx) => accountsRepo(tx).list()),
  );

  app.post(
    '/accounts',
    { schema: { body: CreateAccountInputSchema, response: { 201: AccountSchema } } },
    async (request, reply) => {
      const { tenantId } = auth(request);
      const input = request.body;
      const created = await request.tenantTx(async (tx) => {
        const repo = accountsRepo(tx);
        const parent = await repo.findById(input.parentId);
        if (!parent || parent.archivedAt) throw notFound('Compte parent');
        const codeError = validateChildCode(parent.code, input.code);
        if (codeError) {
          throw new AppError(400, 'INVALID_ACCOUNT_CODE', CHILD_CODE_MESSAGES[codeError]);
        }
        if (parent.isPostable && (await repo.hasLines(parent.id))) {
          throw conflict(
            'ACCOUNT_HAS_LINES',
            `Le compte ${parent.code} a déjà des écritures : il ne peut plus recevoir de sous-comptes`,
          );
        }
        const inheritedRole = parent.isPostable ? await repo.roleOf(parent.id) : undefined;
        let child;
        try {
          child = await repo.insert({
            tenantId,
            code: input.code,
            label: input.label,
            parentId: parent.id,
          });
        } catch (error) {
          if (pgErrorCode(error) === UNIQUE_VIOLATION) {
            throw conflict('ACCOUNT_CODE_TAKEN', `Le compte ${input.code} existe déjà`);
          }
          throw error;
        }
        // A postable parent becomes a heading account; if the application used it, the new
        // sub-account takes over that role.
        if (inheritedRole) await repo.setSystemAccount(inheritedRole, child.id);
        if (parent.isPostable) await repo.setPostable(parent.id, false);
        return { ...child, role: inheritedRole ?? null };
      });
      return reply.status(201).send({
        id: created.id,
        code: created.code,
        label: created.label,
        parentId: created.parentId,
        isPostable: created.isPostable,
        isArchived: false,
        role: created.role,
      });
    },
  );

  app.patch(
    '/accounts/:id',
    { schema: { params: IdParams, body: UpdateAccountInputSchema } },
    async (request, reply) => {
      const { label, archived } = request.body;
      await request.tenantTx(async (tx) => {
        const repo = accountsRepo(tx);
        const account = await repo.findById(request.params.id);
        if (!account) throw notFound('Compte');
        if (archived === true) {
          if (await repo.roleOf(account.id)) {
            throw conflict(
              'ACCOUNT_IN_USE',
              'Ce compte est utilisé par l’application et ne peut pas être archivé',
            );
          }
          if (await repo.hasLines(account.id)) {
            throw conflict(
              'ACCOUNT_HAS_LINES',
              'Ce compte a des écritures et ne peut pas être archivé',
            );
          }
          if (await repo.hasActiveChildren(account.id)) {
            throw conflict('ACCOUNT_HAS_CHILDREN', 'Archivez d’abord ses sous-comptes');
          }
        }
        await repo.update(account.id, {
          ...(label !== undefined ? { label } : {}),
          ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}),
        });
      });
      return reply.status(204).send();
    },
  );

  app.get(
    '/settings/system-accounts',
    { schema: { response: { 200: z.array(SystemAccountSchema) } } },
    async (request) => request.tenantTx((tx) => accountsRepo(tx).listSystemAccounts()),
  );

  app.put(
    '/settings/system-accounts',
    { schema: { body: SetSystemAccountInputSchema } },
    async (request, reply) => {
      try {
        await request.tenantTx((tx) =>
          accountsRepo(tx).setSystemAccount(request.body.role, request.body.accountId),
        );
      } catch (error) {
        if (pgErrorCode(error) === CHECK_VIOLATION) {
          throw new AppError(
            400,
            'SYSTEM_ACCOUNT_NOT_POSTABLE',
            'Choisissez un compte imputable (sans sous-comptes) et non archivé',
          );
        }
        throw error;
      }
      return reply.status(204).send();
    },
  );
}
