import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { me, renderApp, useAccountantView } from '../../test/render';
import { busyDashboard, quietDashboard } from './fixtures';
import { TodoCard } from './TodoCard';

// The dashboard and the books are the accountant view (owners land on "Mon espace").
useAccountantView();

const show = (d = busyDashboard) =>
  render(
    <MemoryRouter>
      <TodoCard dashboard={d} />
    </MemoryRouter>,
  );

describe('À traiter', () => {
  it('W-341 each item links to the screen that fixes it', () => {
    show();
    const list = screen.getByRole('list', { name: 'À traiter' });
    const links = within(list)
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'));
    expect(links).toEqual([
      '/declaration?mois=2026-11',
      '/declaration?mois=2026-11',
      '/ecritures/import',
      '/banque?compte=b1',
      '/ecritures?statut=brouillon',
    ]);
  });

  it('W-342 counts read naturally, singular and plural', () => {
    show();
    expect(screen.getByRole('link', { name: /3 brouillons à comptabiliser/ })).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /1 facture El Fatoora à comptabiliser/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /4 opérations bancaires à rapprocher/ }),
    ).toHaveTextContent('BIAT courant');
    expect(
      screen.getByRole('link', { name: /La déclaration de novembre est bloquée/ }),
    ).toHaveTextContent('1 brouillon daté de novembre');
  });

  it('W-343 nothing left: says so, with the next deadline', () => {
    show(quietDashboard);
    expect(screen.getByText('Rien à traiter')).toBeInTheDocument();
    expect(
      screen.getByText(/Prochaine échéance : déclaration mensuelle de novembre, le 28\/12/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'À traiter' })).toBeNull();
  });

  it('W-344 when the dashboard can’t load, a banner offers to retry', async () => {
    renderApp('/', (url) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
      if (path === '/auth/me') return { status: 200, body: me };
      if (path === '/dashboard')
        return { status: 500, body: { status: 500, title: 'Erreur interne' } };
      if (path === '/fiscal-years' || path === '/entries') return { status: 200, body: [] };
      return { status: 404, body: { status: 404 } };
    });
    expect(await screen.findByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Tableau de bord/ })).toBeInTheDocument();
  });

  it('W-345 the list and its links are named for screen readers', () => {
    show();
    const list = screen.getByRole('list', { name: 'À traiter' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    expect(
      within(list).getByRole('link', { name: /2 points à vérifier dans la TVA de novembre/ }),
    ).toBeInTheDocument();
  });
});
