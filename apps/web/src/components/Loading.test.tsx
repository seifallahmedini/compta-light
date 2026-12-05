import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { me, renderApp } from '../test/render';

describe('loading and error states (review fix)', () => {
  it('a failed request shows an error with a retry, not an endless spinner', async () => {
    let calls = 0;
    renderApp('/historique', (url) => {
      if (url.endsWith('/auth/me')) return { status: 200, body: me };
      if (url.includes('/audit-events')) {
        calls += 1;
        return calls === 1
          ? { status: 500, body: { status: 500, title: 'Erreur interne', code: 'INTERNAL' } }
          : { status: 200, body: { events: [], nextCursor: null } };
      }
      return { status: 404, body: { status: 404 } };
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Une partie de la page');
    expect(screen.getByText(/Le chargement a échoué/)).toBeInTheDocument();
    expect(screen.queryByText(/Rien pour le moment/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText(/Rien pour le moment/)).toBeInTheDocument();
  });

  it('a missing entry says so, and an unknown URL shows a not-found page', async () => {
    renderApp('/ecritures/00000000-0000-4000-8000-000000000000', (url) => {
      if (url.endsWith('/auth/me')) return { status: 200, body: me };
      return { status: 404, body: { status: 404, title: 'Introuvable' } };
    });
    expect(await screen.findByText(/Cette écriture n’existe pas/)).toBeInTheDocument();
  });

  it('unknown URL', async () => {
    renderApp('/nulle-part', (url) => {
      if (url.endsWith('/auth/me')) return { status: 200, body: me };
      return { status: 404, body: { status: 404 } };
    });
    expect(await screen.findByText('Cette page n’existe pas.')).toBeInTheDocument();
  });
});
