import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { me, renderApp } from '../../test/render';
import { VIEW_KEY } from '../../layout/viewMode';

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
  instalments: [
    { dueDate: '2026-06-28', amount: '2400.000', status: 'paid' },
    { dueDate: '2026-09-28', amount: '2400.000', status: 'overdue' },
    { dueDate: '2026-12-28', amount: '2400.000', status: 'due' },
  ],
  balance: '900.000',
  balanceDueDate: '2027-03-25',
  toSetAside: { instalments: '4800.000', balance: '900.000', tva: '0.000', total: '5700.000' },
  rules: [],
  fiscalYearId: 'fy',
};

function server(opts: { noYear?: boolean } = {}) {
  const calls: string[] = [];
  const handler = (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') calls.push(url);
    if (url.endsWith('/auth/me')) return { status: 200, body: me };
    if (url.includes('/owner/forecast')) {
      return opts.noYear
        ? { status: 409, body: { status: 409, code: 'NO_FISCAL_YEAR', title: 'Aucun exercice' } }
        : { status: 200, body: forecast };
    }
    if (url.endsWith('/documents?status=inbox'))
      return { status: 200, body: [{ id: 'd1' }, { id: 'd2' }] };
    if (url.endsWith('/documents/missing'))
      return { status: 200, body: [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }] };
    if (url.endsWith('/documents') && init?.method === 'POST') {
      return { status: 201, body: { id: 'new', kind: 'receipt', mime: 'application/pdf' } };
    }
    if (url.endsWith('/dashboard')) return { status: 500, body: { status: 500 } };
    return { status: 404, body: { status: 404 } };
  };
  return { handler, calls };
}

afterEach(() => localStorage.clear());

describe('owner home', () => {
  it('W-724 owners land on "Mon espace", the accountant view keeps the dashboard', async () => {
    const first = renderApp('/', server().handler);
    expect(await screen.findAllByRole('heading', { name: 'Mon espace' })).not.toHaveLength(0);
    first.unmount();
    localStorage.setItem(VIEW_KEY, 'accountant');
    renderApp('/', server().handler);
    expect(await screen.findByRole('heading', { name: 'Tableau de bord' })).toBeInTheDocument();
  });

  it('W-725 the amount to set aside and what is waiting, with their links', async () => {
    renderApp('/', server().handler);
    const aside = await screen.findByRole('region', { name: 'À mettre de côté' });
    expect(await within(aside).findByText('5 700,000 DT')).toBeInTheDocument();
    expect(within(aside).getByRole('link', { name: 'Voir le détail' })).toHaveAttribute(
      'href',
      '/gerant/impots',
    );
    const todo = screen.getByRole('region', { name: 'À traiter' });
    expect(
      await within(todo).findByRole('link', { name: '2 documents à vérifier' }),
    ).toHaveAttribute('href', '/gerant/documents');
    expect(within(todo).getByRole('link', { name: '3 justificatifs manquants' })).toHaveAttribute(
      'href',
      '/gerant/documents?vue=manquants',
    );
    const next = screen.getByRole('region', { name: 'Que faire maintenant' });
    expect(next).toHaveTextContent('Payer l’acompte n° 2 de 2 400,000 DT');
  });

  it('W-726 shows the next two dates', async () => {
    renderApp('/', server().handler);
    const dates = await screen.findByRole('region', { name: 'Prochaines dates' });
    expect(within(dates).getAllByRole('listitem')).toHaveLength(2);
  });

  it('W-727 a file dropped on the home is added, with a way to open Documents', async () => {
    const { handler, calls } = server();
    renderApp('/', handler);
    const user = userEvent.setup();
    await user.upload(
      await screen.findByLabelText('Déposez une facture ou un reçu'),
      new File(['x'], 'f.pdf', { type: 'application/pdf' }),
    );
    await waitFor(() => expect(calls.some((c) => c.endsWith('/documents'))).toBe(true));
    expect(await screen.findByText('Document ajouté')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ouvrir' })).toBeInTheDocument();
  });

  it('W-728 without a fiscal year, a plain message instead of a figure', async () => {
    renderApp('/', server({ noYear: true }).handler);
    expect(
      await screen.findByText(/Aucun exercice n’est ouvert pour cette année/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/DT$/)).toBeNull();
  });
});
