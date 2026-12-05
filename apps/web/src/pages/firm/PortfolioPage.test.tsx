import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { me, renderApp } from '../../test/render';
import { firm, firmAdminMe, portfolio } from './fixtures';

type Call = { path: string; method: string; body?: unknown };

function api(overrides: Record<string, unknown> = {}, who: unknown = firmAdminMe) {
  const calls: Call[] = [];
  const handler = (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
    const method = init?.method ?? 'GET';
    calls.push({ path, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (path === '/auth/me') return { status: 200, body: who };
    if (path in overrides) return { status: 200, body: overrides[path] };
    if (path === '/firms' && method === 'POST')
      return { status: 201, body: { id: 'f1', name: 'Cabinet Ben Ali', role: 'admin' } };
    if (path === '/firm/clients' && method === 'POST')
      return { status: 201, body: { tenantId: 't-new' } };
    if (path === '/auth/switch') return { status: 200, body: { tenantId: 't-x' } };
    if (path === '/firm/portfolio') return { status: 200, body: portfolio };
    if (path === '/firm') return { status: 200, body: firm };
    if (path === '/dashboard' || path === '/fiscal-years' || path === '/entries')
      return { status: 404, body: { status: 404 } };
    return { status: 404, body: { status: 404 } };
  };
  return { calls, handler };
}

describe('Portefeuille', () => {
  it('W-471 a user creates their firm from the user menu', async () => {
    const { calls, handler } = api({}, me);
    renderApp('/membres', handler);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Mon compte' }));
    await user.click(screen.getByRole('button', { name: 'Créer mon cabinet' }));
    const dialog = screen.getByRole('dialog', { name: 'Créer votre cabinet' });
    await user.type(within(dialog).getByLabelText('Nom du cabinet'), 'Cabinet Ben Ali');
    await user.click(within(dialog).getByRole('button', { name: 'Créer le cabinet' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/firms',
        method: 'POST',
        body: { name: 'Cabinet Ben Ali' },
      }),
    );
    expect(await screen.findByRole('heading', { name: 'Portefeuille' })).toBeInTheDocument();
  });

  it('W-472 one row per client with its status, counts and what is due', async () => {
    renderApp('/cabinet', api().handler);
    const table = await screen.findByRole('table', { name: 'Dossiers clients' });
    const row = within(table).getByRole('row', { name: /Boulangerie El Manar/ });
    expect(row).toHaveTextContent('Bloqué');
    expect(row).toHaveTextContent('2 brouillons de novembre');
    expect(row).toHaveTextContent('Sami Trabelsi');
    const ready = within(table).getByRole('row', { name: /Dar El Kitab/ });
    expect(ready).toHaveTextContent('Prêt à déclarer');
    expect(ready).toHaveTextContent('1 610,700');
    expect(within(table).getByRole('row', { name: /Cabinet dentaire/ })).toHaveTextContent(
      'Déclaré',
    );
  });

  it('W-473 blocked files first; search by name or MF', async () => {
    renderApp('/cabinet', api().handler);
    const table = await screen.findByRole('table', { name: 'Dossiers clients' });
    const names = () =>
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((r) => within(r).getAllByRole('cell')[0]!.textContent);
    expect(names()[0]).toMatch(/Boulangerie/);
    expect(names()[1]).toMatch(/Dar El Kitab/);
    const user = userEvent.setup();
    await user.type(screen.getByRole('searchbox', { name: 'Rechercher un dossier' }), '7654321');
    expect(names()).toHaveLength(1);
    expect(names()[0]).toMatch(/Cabinet dentaire/);
  });

  it('W-474 "Ouvrir le dossier" switches to the client and lands on its dashboard', async () => {
    const { calls, handler } = api();
    renderApp('/cabinet', handler);
    const user = userEvent.setup();
    const row = await screen.findByRole('row', { name: /Atelier Zitouna/ });
    await user.click(
      within(row).getByRole('button', { name: 'Ouvrir le dossier Atelier Zitouna' }),
    );
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/auth/switch',
        method: 'POST',
        body: { tenantId: 't-a' },
      }),
    );
  });

  it('W-475 a new client file: MF checked, created, opened at the opening balances', async () => {
    const { calls, handler } = api();
    renderApp('/cabinet', handler);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Nouveau dossier client' }));
    const dialog = screen.getByRole('dialog', { name: 'Nouveau dossier client' });
    await user.type(within(dialog).getByLabelText('Raison sociale'), 'Société Nour');
    await user.type(within(dialog).getByLabelText('Matricule fiscal'), '12');
    await user.click(within(dialog).getByRole('button', { name: 'Créer le dossier' }));
    expect(within(dialog).getByText(/Matricule fiscal invalide/)).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText('Matricule fiscal'));
    await user.type(within(dialog).getByLabelText('Matricule fiscal'), '1234567/A/A/M/000');
    await user.click(within(dialog).getByRole('button', { name: 'Créer le dossier' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/firm/clients',
        method: 'POST',
        body: {
          name: 'Société Nour',
          matriculeFiscal: '1234567/A/A/M/000',
          fiscalYear: new Date().getFullYear(),
        },
      }),
    );
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/auth/switch',
        method: 'POST',
        body: { tenantId: 't-new' },
      }),
    );
  });

  it('W-476 an empty portfolio says how to start', async () => {
    renderApp('/cabinet', api({ '/firm/portfolio': [] }).handler);
    expect(await screen.findByText('Aucun dossier client pour l’instant')).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: 'Nouveau dossier client' }).length,
    ).toBeGreaterThan(0);
  });
});
