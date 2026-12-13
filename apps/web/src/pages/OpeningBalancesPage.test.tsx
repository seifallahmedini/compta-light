import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { me, renderApp, useAccountantView } from '../test/render';

// The dashboard and the books are the accountant view (owners land on "Mon espace").
useAccountantView();

const account = (id: string, code: string, label: string, isPostable = true) => ({
  id,
  code,
  label,
  isPostable,
  isArchived: false,
  parentId: null,
  classNumber: Number(code[0]),
});
const accounts = [
  account('a101', '1011', 'Capital souscrit'),
  account('a53', '5321', 'Banque BIAT'),
  account('a54', '5411', 'Caisse'),
  account('a60', '6061', 'Achats non stockés'),
  account('a10', '10', 'Capital', false),
];
type Call = { path: string; method: string; body?: unknown };

function api(existing: unknown[] = []) {
  const calls: Call[] = [];
  const handler = (url: string, init?: RequestInit) => {
    const u = new URL(url, 'http://x');
    const path = u.pathname.replace(/^\/api/, '');
    const method = init?.method ?? 'GET';
    calls.push({
      path: path + u.search,
      method,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    if (path === '/auth/me') return { status: 200, body: me };
    if (path === '/accounts') return { status: 200, body: accounts };
    if (path === '/journals')
      return {
        status: 200,
        body: [{ id: 'j-od', code: 'OD', label: 'Opérations diverses', type: 'general' }],
      };
    if (path === '/fiscal-years')
      return {
        status: 200,
        body: [
          { id: 'fy', year: 2027, startDate: '2027-01-01', endDate: '2027-12-31', periods: [] },
        ],
      };
    if (path === '/entries' && method === 'GET') return { status: 200, body: existing };
    if (path === '/entries' && method === 'POST')
      return { status: 201, body: { id: 'e1', number: null } };
    if (path === '/entries/e1/post')
      return { status: 200, body: { id: 'e1', number: 'OD-2027-0001' } };
    return { status: 404, body: { status: 404 } };
  };
  return { calls, handler };
}

async function pick(user: ReturnType<typeof userEvent.setup>, line: number, code: string) {
  const box = screen.getByRole('combobox', { name: `Compte, ligne ${line}` });
  await user.type(box, code);
  await user.keyboard('{Enter}');
}

describe('Soldes d’ouverture', () => {
  it('W-501 only postable balance-sheet accounts are offered', async () => {
    renderApp('/ouverture', api().handler);
    const user = userEvent.setup();
    const box = await screen.findByRole('combobox', { name: 'Compte, ligne 1' });
    await user.type(box, '6061');
    expect(screen.queryByRole('option', { name: /6061/ })).toBeNull();
    await user.clear(box);
    await user.type(box, '10');
    expect(screen.queryByRole('option', { name: /^10\s?Capital$/ })).toBeNull();
    expect(screen.getByRole('option', { name: /1011\s?Capital souscrit/ })).toBeInTheDocument();
  });

  it('W-502 the difference shows live; saving waits until it is zero', async () => {
    renderApp('/ouverture', api().handler);
    const user = userEvent.setup();
    await screen.findByRole('combobox', { name: 'Compte, ligne 1' });
    const save = screen.getByRole('button', { name: 'Enregistrer les soldes d’ouverture' });
    expect(save).toBeDisabled();
    await pick(user, 1, '5321');
    await user.type(screen.getByRole('textbox', { name: 'Débit, ligne 1' }), '12000');
    await pick(user, 2, '1011');
    await user.type(screen.getByRole('textbox', { name: 'Crédit, ligne 2' }), '11000');
    await user.tab();
    expect(screen.getByText('Écart')).toBeInTheDocument();
    expect(screen.getByTestId('difference')).toHaveTextContent('1 000,000');
    expect(save).toBeDisabled();
    await user.clear(screen.getByRole('textbox', { name: 'Crédit, ligne 2' }));
    await user.type(screen.getByRole('textbox', { name: 'Crédit, ligne 2' }), '12000');
    await user.tab();
    expect(screen.getByText('Équilibré')).toBeInTheDocument();
    expect(save).toBeEnabled();
  });

  it('W-503 saving creates the OD on the first day of the year and posts it', async () => {
    const { calls, handler } = api();
    renderApp('/ouverture', handler);
    const user = userEvent.setup();
    await screen.findByRole('combobox', { name: 'Compte, ligne 1' });
    await pick(user, 1, '5321');
    await user.type(screen.getByRole('textbox', { name: 'Débit, ligne 1' }), '12000');
    await pick(user, 2, '1011');
    await user.type(screen.getByRole('textbox', { name: 'Crédit, ligne 2' }), '12000');
    await user.tab();
    await user.click(screen.getByRole('button', { name: 'Enregistrer les soldes d’ouverture' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/entries',
        method: 'POST',
        body: {
          journalId: 'j-od',
          date: '2027-01-01',
          label: 'Soldes d’ouverture',
          lines: [
            { accountId: 'a53', debit: '12000.000', credit: null },
            { accountId: 'a101', debit: null, credit: '12000.000' },
          ],
        },
      }),
    );
    await waitFor(() =>
      expect(calls).toContainEqual({ path: '/entries/e1/post', method: 'POST', body: undefined }),
    );
  });

  it('W-504 when the opening entry exists, it is shown instead of the form', async () => {
    renderApp(
      '/ouverture',
      api([
        {
          id: 'e9',
          number: 'OD-2027-0001',
          date: '2027-01-01',
          label: 'Soldes d’ouverture',
          status: 'posted',
        },
      ]).handler,
    );
    const done = await screen.findByRole('link', { name: /Voir l’écriture OD-2027-0001/ });
    expect(done).toHaveAttribute('href', '/ecritures/e9');
    expect(screen.queryByRole('combobox', { name: 'Compte, ligne 1' })).toBeNull();
  });

  it('W-505 the setup checklist links to the opening balances while nothing is posted', async () => {
    renderApp('/', (url) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
      if (path === '/auth/me') return { status: 200, body: me };
      if (path === '/fiscal-years')
        return { status: 200, body: [{ id: 'fy', year: 2027, periods: [] }] };
      if (path === '/entries') return { status: 200, body: [] };
      return { status: 404, body: { status: 404 } };
    });
    const checklist = await screen.findByRole('region', {
      name: 'Mettez en place votre comptabilité',
    });
    expect(
      within(checklist).getByRole('link', { name: 'Saisir les soldes d’ouverture' }),
    ).toHaveAttribute('href', '/ouverture');
  });
});
