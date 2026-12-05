import type { FastifyRequest } from 'fastify';
import type { FirmRef } from '@compta/domain';
import type { Db } from '../../db/client.js';
import { AppError, notFound } from '../../errors.js';
import { user } from '../auth/session.js';
import { firmsRepo } from './repo.js';

/** The signed-in user's firm (404 if none); with `admin`, 403 for collaborators. */
export async function myFirm(db: Db, request: FastifyRequest, admin = false): Promise<FirmRef> {
  const firm = await firmsRepo(db).membershipOf(user(request).userId);
  if (!firm) throw notFound('Cabinet');
  if (admin && firm.role !== 'admin') {
    throw new AppError(403, 'FORBIDDEN', 'Réservé aux administrateurs du cabinet');
  }
  return firm;
}
