import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  isValidIsoDate,
  portfolioStatus,
  PortfolioRowSchema,
  type PortfolioRow,
} from '@compta/domain';
import { withTenant } from '../../db/withTenant.js';
import { requireUser, user } from '../auth/session.js';
import { dashboard, tunisToday } from '../dashboard/queries.js';
import { myFirm } from './access.js';
import { firmsRepo } from './repo.js';

export async function firmPortfolioRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const db = app.db;
  const repo = firmsRepo(db);

  /**
   * One row per client the user can see (admins: every active client; collaborators: theirs),
   * each computed by the dashboard query inside that client's own tenant transaction.
   */
  app.get(
    '/firm/portfolio',
    {
      preHandler: requireUser,
      schema: {
        querystring: z.object({ today: z.string().optional() }),
        response: { 200: z.array(PortfolioRowSchema) },
      },
    },
    async (request) => {
      const firm = await myFirm(db, request);
      const { userId } = user(request);
      const asked = request.query.today;
      const today =
        app.config.NODE_ENV === 'test' && asked && isValidIsoDate(asked) ? asked : tunisToday();
      const [clients, members] = await Promise.all([repo.clients(firm.id), repo.members(firm.id)]);
      const names = new Map(members.map((m) => [m.userId, m.fullName || m.email]));
      const visible =
        firm.role === 'admin' ? clients : clients.filter((c) => c.assignees.includes(userId));

      const rows: PortfolioRow[] = [];
      for (const c of visible) {
        const d = await withTenant(db, c.tenantId, (tx) => dashboard(tx, today));
        const s = portfolioStatus(d);
        rows.push({
          tenantId: c.tenantId,
          name: c.name,
          matriculeFiscal: c.matriculeFiscal,
          assignees: c.assignees.map((id) => ({ userId: id, name: names.get(id) ?? '' })),
          status: s.status,
          month: s.month,
          daysLeft: d.declaration.daysLeft,
          draftCount: s.draftCount,
          earlierOpenMonths: s.earlierOpenMonths,
          warnings: s.warnings,
          drafts: d.drafts,
          teifPending: d.teifPending,
          bankUnmatched: d.bankAccounts.reduce((n, b) => n + b.unmatched, 0),
          toPay: d.figures.taxes?.toPay ?? null,
          tvaCredit: d.figures.taxes?.tvaCredit ?? null,
        });
      }
      return rows;
    },
  );
}
