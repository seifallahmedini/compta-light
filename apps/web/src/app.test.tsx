import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { me, renderApp, useAccountantView } from './test/render';

// The dashboard and the books are the accountant view (owners land on "Mon espace").
useAccountantView();

describe('web skeleton', () => {
  it('W-007-01 login form shows French validation messages', async () => {
    renderApp('/connexion', () => ({ status: 401, body: { status: 401 } }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Se connecter' }));
    expect(await screen.findByText('Saisissez votre adresse e-mail')).toBeInTheDocument();
    expect(screen.getByText('Saisissez votre mot de passe')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Adresse e-mail'), 'pas-un-email');
    await user.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(await screen.findByText('Adresse e-mail invalide')).toBeInTheDocument();
  });

  it('W-007-01 shows the server error on wrong credentials', async () => {
    renderApp('/connexion', (url) =>
      url.endsWith('/auth/login')
        ? { status: 401, body: { status: 401, title: 'E-mail ou mot de passe incorrect' } }
        : { status: 401, body: { status: 401 } },
    );
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Adresse e-mail'), 'seif@titancore.tn');
    await user.type(screen.getByLabelText('Mot de passe'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou mot de passe incorrect');
  });

  it('W-007-02 a 401 from any API call sends the user back to the login page', async () => {
    renderApp('/', (url) => {
      if (url.endsWith('/auth/me')) return { status: 200, body: me };
      if (url.endsWith('/company')) return { status: 401, body: { status: 401 } };
      return { status: 404 };
    });
    expect(await screen.findByRole('button', { name: 'Se connecter' })).toBeInTheDocument();
  });

  it('W-007-03 the auth guard hides app routes when logged out', async () => {
    renderApp('/', () => ({ status: 401, body: { status: 401 } }));
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Navigation principale' })).toBeNull();
  });

  it('shows the shell and the company when signed in', async () => {
    renderApp('/', (url) => {
      if (url.endsWith('/auth/me')) return { status: 200, body: me };
      if (url.endsWith('/company'))
        return { status: 200, body: { id: 't1', name: 'TitanCore SUARL', matriculeFiscal: 'X' } };
      return { status: 404 };
    });
    expect(
      await screen.findByRole('navigation', { name: 'Navigation principale' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText('TitanCore SUARL').length).toBeGreaterThan(0));
  });
});

describe('sign-in flow', () => {
  it('goes to the dashboard after a successful login when /auth/me was 401 before', async () => {
    let loggedIn = false;
    renderApp('/', (url) => {
      if (url.endsWith('/auth/login')) {
        loggedIn = true;
        return { status: 200, body: { userId: 'u1', tenantId: 't1' } };
      }
      if (url.endsWith('/auth/me'))
        return loggedIn ? { status: 200, body: me } : { status: 401, body: { status: 401 } };
      if (url.endsWith('/company'))
        return { status: 200, body: { id: 't1', name: 'TitanCore SUARL', matriculeFiscal: 'X' } };
      return { status: 404 };
    });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Adresse e-mail'), 'seif@titancore.tn');
    await user.type(screen.getByLabelText('Mot de passe'), 'correct-horse-battery');
    await user.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(await screen.findByRole('heading', { name: /Tableau de bord/ })).toBeInTheDocument();
  });
});
