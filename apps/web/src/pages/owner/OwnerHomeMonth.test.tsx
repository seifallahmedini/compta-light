import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { MonthDetail, MonthList } from '@compta/domain';
import { me, renderApp } from '../../test/render';

const forecast = {
  yearStart: '2026-01-01',
  yearEnd: '2026-12-31',
  today: '2026-12-13',
  elapsedDays: 347,
  yearDays: 365,
  projected: true,
  projectionNote: null,
  turnoverHt: '0',
  turnoverTtc: '0',
  revenue: '0',
  expenses: '0',
  result: '0',
  is: '0',
  minimumTax: '500.000',
  taxDue: '500.000',
  applied: 'MINIMUM',
  css: '400.000',
  rsSuffered: '0',
  instalmentsPaid: '0',
  instalmentCredit: '0',
  previousIs: '8000.000',
  instalments: [{ dueDate: '2026-12-28', amount: '2400.000', status: 'due' }],
  balance: '900.000',
  balanceDueDate: '2027-03-25',
  toSetAside: { instalments: '2400.000', balance: '900.000', tva: '0.000', total: '3300.000' },
  rules: [],
  fiscalYearId: 'fy',
};

const item = (month: string, closed: boolean) => ({
  month,
  closed,
  ready: false,
  gapCount: 0,
  deadline: { dueDate: '2026-12-28', assumed: false, daysLeft: 15 },
});
const list = (months: ReturnType<typeof item>[]): MonthList => ({
  months,
  remoteDeclaration: false,
});

const detail = (
  gaps: MonthDetail['checklist']['gaps'],
): Pick<MonthDetail, 'month' | 'closed' | 'checklist' | 'deadline'> => ({
  month: '2026-11',
  closed: false,
  checklist: {
    slots: {
      purchases: { state: 'ok', count: 1 },
      sales: { state: 'ok', count: 1 },
      certificates: { state: 'ok', count: 0 },
      statement: { state: 'ok', count: 1 },
    },
    blockers: { inbox: 0, drafts: 0, foreignWithoutDinar: 0 },
    gaps,
    ready: gaps.length === 0,
  },
  deadline: { dueDate: '2026-12-28', assumed: false, daysLeft: 15 },
});

function server(months: MonthList, d: ReturnType<typeof detail>) {
  return (url: string) => {
    if (url.endsWith('/auth/me')) return { status: 200, body: me };
    if (url.includes('/owner/forecast')) return { status: 200, body: forecast };
    if (url.endsWith('/documents?status=inbox')) return { status: 200, body: [] };
    if (url.endsWith('/documents/missing')) return { status: 200, body: [] };
    if (url.endsWith('/owner/months')) return { status: 200, body: months };
    if (/\/owner\/months\/2026-11$/.test(url)) return { status: 200, body: d };
    return { status: 404, body: { status: 404 } };
  };
}

afterEach(() => localStorage.clear());

describe('Mon espace: the month being declared', () => {
  it('W-813 names what is missing and links to the month', async () => {
    renderApp(
      '/',
      server(
        list([item('2026-12', false), item('2026-11', false)]),
        detail([{ code: 'STATEMENT_MISSING', count: 1 }]),
      ),
    );
    const next = await screen.findByRole('region', { name: 'Que faire maintenant' });
    const link = await within(next).findByRole('link', { name: 'Il manque le relevé de novembre' });
    expect(link).toHaveAttribute('href', '/gerant/mois/2026-11');
  });

  it('W-813 says the month is ready, with the date to file by', async () => {
    renderApp('/', server(list([item('2026-12', false), item('2026-11', false)]), detail([])));
    const next = await screen.findByRole('region', { name: 'Que faire maintenant' });
    const link = await within(next).findByRole('link', {
      name: 'Novembre est prêt : à déposer avant le 28 décembre 2026',
    });
    expect(link).toHaveAttribute('href', '/gerant/mois/2026-11');
  });

  it('W-813 a month already closed leaves the usual next action', async () => {
    renderApp('/', server(list([item('2026-12', false), item('2026-11', true)]), detail([])));
    const next = await screen.findByRole('region', { name: 'Que faire maintenant' });
    expect(await within(next).findByText(/Prévoir l’acompte/)).toBeInTheDocument();
    expect(within(next).queryByRole('link', { name: /Novembre/ })).toBeNull();
  });

  it('W-814 the owner nav has "Mois", and so does the command bar', async () => {
    const user = userEvent.setup();
    renderApp('/', server(list([]), detail([])));
    const nav = await screen.findByRole('navigation', { name: 'Navigation principale' });
    expect(within(nav).getByRole('link', { name: 'Mois' })).toHaveAttribute('href', '/gerant/mois');
    await user.click(screen.getByRole('button', { name: /Rechercher/ }));
    await user.keyboard('mois');
    expect(await screen.findByRole('option', { name: /^Mois/ })).toBeInTheDocument();
  });
});
