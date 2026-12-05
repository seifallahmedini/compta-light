import type { Dashboard } from '@compta/domain';

/** A dashboard payload for tests: nothing to do unless overridden. */
export const quietDashboard: Dashboard = {
  today: '2026-12-05',
  hasCurrentFiscalYear: true,
  drafts: 0,
  teifPending: 0,
  bankAccounts: [],
  declaration: {
    month: '2026-11',
    dueDate: '2026-12-28',
    daysLeft: 23,
    status: 'open',
    draftCount: 0,
    earlierOpenMonths: [],
    warnings: 0,
  },
  figures: {
    bank: '12450.300',
    cash: '310.000',
    clients: '4766.000',
    suppliers: '1190.000',
    taxes: {
      tvaDue: '570.000',
      tvaCredit: '0.000',
      withheld: '35.700',
      stampDuty: '4.000',
      toPay: '609.700',
    },
  },
};

export const busyDashboard: Dashboard = {
  ...quietDashboard,
  drafts: 3,
  teifPending: 1,
  bankAccounts: [
    { id: 'b1', label: 'BIAT courant', unmatched: 4 },
    { id: 'b2', label: 'Attijari', unmatched: 0 },
  ],
  declaration: { ...quietDashboard.declaration, draftCount: 1, warnings: 2 },
};
