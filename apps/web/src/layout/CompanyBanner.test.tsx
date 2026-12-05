import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Me } from '@compta/domain';
import { me, renderApp } from '../test/render';
import { firm } from '../pages/firm/fixtures';
import { UserMenu } from './UserMenu';

const inClient = {
  ...me,
  tenant: { id: 't-a', name: 'Atelier Zitouna', matriculeFiscal: '1234567AAM000' },
  role: 'accountant',
  memberships: [
    { tenantId: 't1', tenantName: 'TitanCore SUARL', role: 'owner' },
    { tenantId: 't-a', tenantName: 'Atelier Zitouna', role: 'accountant' },
    { tenantId: 't-b', tenantName: 'Boulangerie El Manar', role: 'accountant' },
  ],
  firm: { id: 'f1', name: 'Cabinet Ben Ali', role: 'admin' },
};
const firmWithClients = {
  ...firm,
  clients: [
    {
      tenantId: 't-a',
      name: 'Atelier Zitouna',
      matriculeFiscal: '1234567AAM000',
      assignees: [],
      createdAt: '',
    },
    {
      tenantId: 't-b',
      name: 'Boulangerie El Manar',
      matriculeFiscal: '7654321CAM000',
      assignees: [],
      createdAt: '',
    },
  ],
};
type Call = { path: string; method: string };

function api(who: unknown) {
  const calls: Call[] = [];
  const handler = (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
    const method = init?.method ?? 'GET';
    calls.push({ path, method });
    if (path === '/auth/me') return { status: 200, body: who };
    if (path === '/firm') return { status: 200, body: firmWithClients };
    if (path === '/firm/portfolio') return { status: 200, body: [] };
    if (method === 'POST') return { status: 204 };
    return { status: 404, body: { status: 404 } };
  };
  return { calls, handler };
}

describe('company banner', () => {
  it('W-491 inside a client file, firm staff see which company and a way back', async () => {
    renderApp('/tiers', api(inClient).handler);
    const banner = await screen.findByRole('region', { name: 'Dossier en cours' });
    expect(banner).toHaveTextContent('Atelier Zitouna');
    expect(banner).toHaveTextContent('MF 1234567A/A/M/000');
    expect(within(banner).getByRole('link', { name: 'Portefeuille' })).toHaveAttribute(
      'href',
      '/cabinet',
    );
  });

  it('W-492 a gérant without a firm sees no banner', async () => {
    renderApp('/tiers', api(me).handler);
    await screen.findByRole('heading', { name: /Tiers/ });
    expect(screen.queryByRole('region', { name: 'Dossier en cours' })).toBeNull();
  });

  it('W-493 the switcher groups the firm’s clients apart from other companies', async () => {
    render(
      <UserMenu
        me={inClient as Me}
        firmClientIds={new Set(['t-a', 't-b'])}
        onLogout={vi.fn()}
        onSwitch={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Mon compte' }));
    const clients = screen.getByRole('list', { name: 'Cabinet Ben Ali' });
    expect(within(clients).getAllByRole('listitem')).toHaveLength(2);
    const others = screen.getByRole('list', { name: 'Autres sociétés' });
    expect(within(others).getByText('TitanCore SUARL')).toBeInTheDocument();
  });

  it('W-494 an admin takes a client out of the portfolio after a clear confirmation', async () => {
    const { calls, handler } = api(inClient);
    renderApp('/tiers', handler);
    const user = userEvent.setup();
    const banner = await screen.findByRole('region', { name: 'Dossier en cours' });
    await user.click(within(banner).getByRole('button', { name: 'Retirer du portefeuille' }));
    const dialog = screen.getByRole('dialog', {
      name: 'Retirer Atelier Zitouna du portefeuille ?',
    });
    expect(dialog).toHaveTextContent('Plus personne du cabinet n’aura accès à ce dossier');
    await user.click(within(dialog).getByRole('button', { name: 'Retirer du portefeuille' }));
    await waitFor(() =>
      expect(calls).toContainEqual({ path: '/firm/clients/t-a/end', method: 'POST' }),
    );
    expect(await screen.findByRole('heading', { name: 'Portefeuille' })).toBeInTheDocument();
  });
});
