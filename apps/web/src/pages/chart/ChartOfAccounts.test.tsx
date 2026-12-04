import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Account } from '@compta/domain';
import { me, renderApp } from '../../test/render';

const acc = (
  code: string,
  label: string,
  parent: string | null,
  isPostable: boolean,
  role: string | null = null,
): Account => ({
  id: `id-${code}`,
  code,
  label,
  parentId: parent ? `id-${parent}` : null,
  isPostable,
  isArchived: false,
  role: role as Account['role'],
});

const ACCOUNTS: Account[] = [
  acc('41', 'Clients & comptes rattachés', null, false),
  acc('411', 'Clients', '41', false),
  acc('4111', 'Clients - ventes de biens ou de prestations de services', '411', true, 'CLIENTS'),
  acc('60', 'Achats (sauf 603)', null, false),
  acc('606', 'Achats non stockés de matières et fournitures', '60', true),
  acc('70', 'Ventes de produits fabriqués, prestations de services, marchandises', null, false),
  acc('705', 'Études et prestations de services', '70', true, 'DEFAULT_REVENUE'),
];

function render(onPost?: (body: unknown) => { status: number; body?: unknown }) {
  return renderApp('/plan-comptable', (url, init) => {
    if (url.endsWith('/auth/me')) return { status: 200, body: me };
    if (url.endsWith('/accounts') && init?.method === 'POST') {
      return onPost ? onPost(JSON.parse(String(init.body))) : { status: 500 };
    }
    if (url.endsWith('/accounts')) return { status: 200, body: ACCOUNTS };
    return { status: 404 };
  });
}

describe('Chart of accounts', () => {
  it('W-011-01 renders the chart as a tree, expands branches and filters', async () => {
    render();
    expect(await screen.findByRole('heading', { name: 'Plan comptable' })).toBeInTheDocument();
    const table = await screen.findByRole('table');
    // Two-digit accounts open by default: 41, 411, 60, 606, 70, 705 (4111 is inside 411).
    expect(within(table).getAllByRole('row')).toHaveLength(7);
    expect(within(table).queryByText('4111')).toBeNull();

    const user = userEvent.setup();
    await user.click(within(table).getByRole('button', { name: 'Déplier 411' }));
    expect(within(table).getByText('4111')).toBeInTheDocument();
    expect(within(table).getByText('Clients', { selector: '.tag' })).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox'), 'etudes');
    expect(within(table).getAllByRole('row')).toHaveLength(3); // 70 (ancestor) + 705
    expect(within(table).getByText('705')).toBeInTheDocument();

    await user.clear(screen.getByRole('searchbox'));
    await user.click(screen.getByRole('button', { name: 'Classe 6, Charges' }));
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Tout replier' }));
    expect(within(table).getAllByRole('row')).toHaveLength(2);
  });

  it('W-011-02 the add dialog checks that the code extends the parent', async () => {
    let posted: unknown;
    render((body) => {
      posted = body;
      return { status: 201, body: acc('6061', 'Fournitures de bureau', '606', true) };
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Ajouter un sous-compte (606)' }));
    const dialog = screen.getByRole('dialog', { name: 'Nouveau sous-compte' });
    const code = within(dialog).getByLabelText('Numéro');
    expect(code).toHaveValue('606');
    await user.clear(code);
    await user.type(code, '6071');
    await user.type(within(dialog).getByLabelText('Libellé'), 'Fournitures de bureau');
    await user.click(within(dialog).getByRole('button', { name: 'Créer le compte' }));
    expect(
      within(dialog).getByText(
        'Le numéro doit commencer par celui du compte parent et être plus long.',
      ),
    ).toBeInTheDocument();
    expect(posted).toBeUndefined();

    await user.clear(code);
    await user.type(code, '6061');
    await user.click(within(dialog).getByRole('button', { name: 'Créer le compte' }));
    await waitFor(() =>
      expect(posted).toEqual({ parentId: 'id-606', code: '6061', label: 'Fournitures de bureau' }),
    );
    expect(await screen.findByText('Compte 6061 créé.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes the dialog with Escape', async () => {
    render();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Ajouter un sous-compte (606)' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
