import type { Firm, PortfolioRow } from '@compta/domain';
import { me } from '../../test/render';

export const firmAdminMe = {
  ...me,
  firm: { id: 'f1', name: 'Cabinet Ben Ali', role: 'admin' as const },
};

export const firm: Firm = {
  id: 'f1',
  name: 'Cabinet Ben Ali',
  role: 'admin',
  members: [
    {
      userId: 'u1',
      email: 'admin@cab.tn',
      fullName: 'Seif Allah',
      role: 'admin',
      joinedAt: '2026-12-01T10:00:00Z',
    },
    {
      userId: 'u2',
      email: 'sami@cab.tn',
      fullName: 'Sami Trabelsi',
      role: 'collaborator',
      joinedAt: '2026-12-02T10:00:00Z',
    },
  ],
  clients: [],
  invitations: [],
};

const row = (
  r: Partial<PortfolioRow> & Pick<PortfolioRow, 'tenantId' | 'name' | 'status'>,
): PortfolioRow => ({
  matriculeFiscal: '1234567AAM000',
  assignees: [],
  month: '2026-11',
  daysLeft: 23,
  draftCount: 0,
  earlierOpenMonths: [],
  warnings: 0,
  drafts: 0,
  teifPending: 0,
  bankUnmatched: 0,
  toPay: '0.000',
  tvaCredit: '0.000',
  ...r,
});

export const portfolio: PortfolioRow[] = [
  row({ tenantId: 't-a', name: 'Atelier Zitouna', status: 'todo', drafts: 1, toPay: '420.500' }),
  row({
    tenantId: 't-b',
    name: 'Boulangerie El Manar',
    status: 'blocked',
    draftCount: 2,
    drafts: 2,
    bankUnmatched: 5,
    assignees: [{ userId: 'u2', name: 'Sami Trabelsi' }],
  }),
  row({
    tenantId: 't-c',
    name: 'Cabinet dentaire Lac 2',
    status: 'declared',
    matriculeFiscal: '7654321CAM000',
  }),
  row({
    tenantId: 't-d',
    name: 'Dar El Kitab',
    status: 'ready',
    daysLeft: 6,
    teifPending: 1,
    toPay: '1610.700',
  }),
];
