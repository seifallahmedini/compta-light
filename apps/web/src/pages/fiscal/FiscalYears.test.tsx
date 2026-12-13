import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { monthlyPeriods, type FiscalYear } from '@compta/domain';
import { me, renderApp, useAccountantView } from '../../test/render';
import { suggestedYear } from './queries';

// The dashboard and the books are the accountant view (owners land on "Mon espace").
useAccountantView();

const fy = (year: number): FiscalYear => ({
  id: `fy-${year}`,
  year,
  startDate: `${year}-01-01`,
  endDate: `${year}-12-31`,
  periods: monthlyPeriods(year).map((p) => ({ ...p, id: `p-${year}-${p.month}`, status: 'open' })),
});

describe('Fiscal years', () => {
  it('suggests the current year first, then the year after the last', () => {
    expect(suggestedYear([], new Date(2026, 11, 4))).toBe(2026);
    expect(suggestedYear([fy(2026), fy(2027)])).toBe(2028);
  });

  it('shows the empty state, opens a year and lists its 12 months', async () => {
    let years: FiscalYear[] = [];
    let posted: unknown;
    renderApp('/exercices', (url, init) => {
      if (url.endsWith('/auth/me')) return { status: 200, body: me };
      if (url.endsWith('/fiscal-years') && init?.method === 'POST') {
        posted = JSON.parse(String(init.body));
        years = [fy(2026)];
        return { status: 201, body: years[0] };
      }
      if (url.endsWith('/fiscal-years')) return { status: 200, body: years };
      return { status: 404 };
    });
    expect(await screen.findByText('Aucun exercice ouvert')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Ouvrir l’exercice/ }));
    const dialog = screen.getByRole('dialog', { name: 'Ouvrir un exercice' });
    const field = within(dialog).getByLabelText('Année');
    await user.clear(field);
    await user.type(field, '26');
    await user.click(within(dialog).getByRole('button', { name: /Ouvrir l’exercice/ }));
    expect(within(dialog).getByText('Indiquez une année entre 2000 et 2100.')).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, '2026');
    await user.click(within(dialog).getByRole('button', { name: 'Ouvrir l’exercice 2026' }));
    await waitFor(() => expect(posted).toEqual({ year: 2026 }));
    expect(await screen.findByRole('heading', { name: 'Exercice 2026' })).toBeInTheDocument();
    expect(screen.getAllByText('Ouverte')).toHaveLength(12);
    expect(screen.getByText('Exercice 2026 ouvert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ouvrir l’exercice 2027' })).toBeInTheDocument();
  });

  it('the dashboard links to the next setup step and ticks it once a year exists', async () => {
    let years: FiscalYear[] = [];
    const view = renderApp('/', (url) => {
      if (url.endsWith('/auth/me')) return { status: 200, body: me };
      if (url.endsWith('/company')) return { status: 200, body: me.tenant };
      if (url.endsWith('/fiscal-years')) return { status: 200, body: years };
      return { status: 404 };
    });
    expect(await screen.findByRole('link', { name: 'Ouvrir un exercice' })).toHaveAttribute(
      'href',
      '/exercices',
    );
    years = [fy(2026)];
    await view.queryClient.invalidateQueries();
    expect(await screen.findByRole('link', { name: 'Voir le plan comptable' })).toHaveAttribute(
      'href',
      '/plan-comptable',
    );
    expect(screen.getByText('2 sur 5')).toBeInTheDocument();
  });
});
