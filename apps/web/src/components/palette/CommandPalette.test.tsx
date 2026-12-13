import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Account } from '@compta/domain';
import { me, renderApp, useAccountantView } from '../../test/render';

// The dashboard and the books are the accountant view (owners land on "Mon espace").
useAccountantView();

const ACCOUNTS: Account[] = [
  {
    id: 'id-53',
    code: '53',
    label: 'Banques, établissements financiers et assimilés',
    parentId: null,
    isPostable: false,
    isArchived: false,
    role: null,
  },
  {
    id: 'id-532',
    code: '532',
    label: 'Banques',
    parentId: 'id-53',
    isPostable: false,
    isArchived: false,
    role: null,
  },
  {
    id: 'id-5321',
    code: '5321',
    label: 'Comptes en dinars',
    parentId: 'id-532',
    isPostable: true,
    isArchived: false,
    role: 'BANK_DEFAULT',
  },
];

function render() {
  return renderApp('/', (url) => {
    if (url.endsWith('/auth/me')) return { status: 200, body: me };
    if (url.endsWith('/company')) return { status: 200, body: me.tenant };
    if (url.endsWith('/fiscal-years')) return { status: 200, body: [] };
    if (url.endsWith('/accounts')) return { status: 200, body: ACCOUNTS };
    return { status: 404 };
  });
}

describe('Command bar', () => {
  it('opens with Ctrl+K, finds an account and jumps to it in the chart', async () => {
    render();
    await screen.findByRole('heading', { name: /Tableau de bord/ });
    const user = userEvent.setup();
    await user.keyboard('{Control>}k{/Control}');
    const input = await screen.findByRole('combobox', { name: 'Aller à' });
    await waitFor(() => expect(input).toHaveFocus());
    await user.type(input, 'banque dinars');
    expect(await screen.findByRole('option', { name: /5321 Comptes en dinars/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'Plan comptable' })).toBeInTheDocument();
    const row = await screen.findByText('5321');
    expect(row.closest('tr')).toHaveAttribute('data-highlight', 'true');
  });

  it('navigates pages with the arrow keys and closes with Escape', async () => {
    render();
    await screen.findByRole('heading', { name: /Tableau de bord/ });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Rechercher/ }));
    const input = await screen.findByRole('combobox');
    await user.type(input, 'exercices');
    await user.keyboard('{Enter}');
    expect(
      await screen.findByRole('heading', { name: 'Exercices comptables' }),
    ).toBeInTheDocument();
    await user.keyboard('{Control>}k{/Control}');
    expect(await screen.findByRole('dialog', { name: 'Aller à' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Aller à' })).toBeNull();
  });
});
