import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { me, renderApp } from '../test/render';

describe('failed loads (review re-check)', () => {
  it('the bank page says when its data failed to load, and retries', async () => {
    let fail = true;
    renderApp('/banque', (url) => {
      if (url.endsWith('/auth/me')) return { status: 200, body: me };
      if (url.endsWith('/bank-accounts'))
        return fail
          ? { status: 500, body: { status: 500, title: 'Erreur interne', code: 'INTERNAL' } }
          : { status: 200, body: [] };
      if (url.includes('/imports')) return { status: 200, body: [] };
      return { status: 404, body: { status: 404 } };
    });
    expect(
      await screen.findByText(/Une partie de la page n’a pas pu être chargée/),
    ).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText(/Aucun compte bancaire pour l’instant/)).toBeInTheDocument();
    expect(screen.queryByText(/Une partie de la page/)).toBeNull();
  });
});
