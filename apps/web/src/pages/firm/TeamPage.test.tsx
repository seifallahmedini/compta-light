import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../../test/render';
import { firm, firmAdminMe } from './fixtures';

const withClients = {
  ...firm,
  clients: [
    {
      tenantId: 't-a',
      name: 'Atelier Zitouna',
      matriculeFiscal: '1234567AAM000',
      assignees: [],
      createdAt: '2026-12-01T10:00:00Z',
    },
    {
      tenantId: 't-b',
      name: 'Boulangerie El Manar',
      matriculeFiscal: '7654321CAM000',
      assignees: ['u2'],
      createdAt: '2026-12-01T10:00:00Z',
    },
  ],
  invitations: [
    {
      id: 'i1',
      email: 'leila@cab.tn',
      createdAt: '2026-12-04T10:00:00Z',
      expiresAt: '2026-12-11T10:00:00Z',
    },
  ],
};
type Call = { path: string; method: string; body?: unknown };

function api(who: unknown = firmAdminMe, body: unknown = withClients) {
  const calls: Call[] = [];
  const handler = (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
    const method = init?.method ?? 'GET';
    calls.push({ path, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (path === '/auth/me') return { status: 200, body: who };
    if (path === '/firm' && method === 'GET') return { status: 200, body };
    if (path === '/firm/invitations' && method === 'POST')
      return {
        status: 201,
        body: {
          id: 'i2',
          email: 'nour@cab.tn',
          createdAt: '',
          expiresAt: '',
          link: 'http://localhost/invitation-cabinet/tok123',
        },
      };
    if (method === 'PUT' || method === 'DELETE') return { status: 204 };
    return { status: 404, body: { status: 404 } };
  };
  return { calls, handler };
}

describe('Équipe du cabinet', () => {
  it('W-481 lists the team; an admin can remove and invite', async () => {
    renderApp('/cabinet/equipe', api().handler);
    const team = await screen.findByRole('table', { name: 'Équipe du cabinet' });
    expect(within(team).getByRole('row', { name: /Seif Allah/ })).toHaveTextContent(
      'Administrateur',
    );
    const sami = within(team).getByRole('row', { name: /Sami Trabelsi/ });
    expect(sami).toHaveTextContent('Collaborateur');
    expect(
      within(sami).getByRole('button', { name: 'Retirer Sami Trabelsi du cabinet' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Créer un lien d’invitation' })).toBeInTheDocument();
  });

  it('W-482 an invitation link is shown once, copyable, and pending ones can be cancelled', async () => {
    const { calls, handler } = api();
    renderApp('/cabinet/equipe', handler);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Adresse e-mail du collaborateur'), 'nour@cab.tn');
    await user.click(screen.getByRole('button', { name: 'Créer un lien d’invitation' }));
    expect(
      await screen.findByDisplayValue('http://localhost/invitation-cabinet/tok123'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copier le lien' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Annuler l’invitation de leila@cab.tn' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/firm/invitations/i1',
        method: 'DELETE',
        body: undefined,
      }),
    );
  });

  it('W-483 ticking a box gives access to that client', async () => {
    const { calls, handler } = api();
    renderApp('/cabinet/equipe', handler);
    const user = userEvent.setup();
    const grid = await screen.findByRole('table', { name: 'Accès aux dossiers' });
    await user.click(
      within(grid).getByRole('checkbox', { name: 'Sami Trabelsi sur Atelier Zitouna' }),
    );
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/firm/clients/t-a/assignees',
        method: 'PUT',
        body: { userIds: ['u2'] },
      }),
    );
    expect(await screen.findByText('Accès mis à jour pour Atelier Zitouna')).toBeInTheDocument();
  });

  it('W-484 removing someone says what they lose', async () => {
    const { calls, handler } = api();
    renderApp('/cabinet/equipe', handler);
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: 'Retirer Sami Trabelsi du cabinet' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Retirer Sami Trabelsi du cabinet ?' });
    expect(dialog).toHaveTextContent('perd l’accès à tous les dossiers du cabinet');
    await user.click(within(dialog).getByRole('button', { name: 'Retirer du cabinet' }));
    await waitFor(() =>
      expect(calls).toContainEqual({ path: '/firm/members/u2', method: 'DELETE', body: undefined }),
    );
  });

  it('W-485 the firm invitation page: a new account joins the firm', async () => {
    const calls: Call[] = [];
    renderApp('/invitation-cabinet/tok123', (url, init) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
      const method = init?.method ?? 'GET';
      calls.push({ path, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (path === '/firm-invitations/tok123')
        return {
          status: 200,
          body: {
            firmName: 'Cabinet Ben Ali',
            email: 'nour@cab.tn',
            invitedBy: 'Seif Allah',
            existingUser: false,
          },
        };
      if (path === '/firm-invitations/tok123/accept')
        return { status: 200, body: { userId: 'u9', tenantId: null } };
      return { status: 401, body: { status: 401 } };
    });
    expect(
      await screen.findByRole('heading', { name: 'Rejoindre Cabinet Ben Ali' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Seif Allah vous invite à rejoindre le cabinet en tant que collaborateur/),
    ).toBeInTheDocument();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Nom complet'), 'Nour Ben Salah');
    await user.type(screen.getByLabelText('Choisissez un mot de passe'), 'correct-horse-battery');
    await user.click(screen.getByRole('button', { name: 'Rejoindre Cabinet Ben Ali' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/firm-invitations/tok123/accept',
        method: 'POST',
        body: { password: 'correct-horse-battery', fullName: 'Nour Ben Salah' },
      }),
    );
  });
});
