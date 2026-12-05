import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { MoneyInput } from '../../components/MoneyInput';
import { me, renderApp } from '../../test/render';

const accounts = [
  {
    id: 'a411',
    code: '4111',
    label: 'Clients',
    parentId: null,
    isPostable: true,
    isArchived: false,
    role: 'CLIENTS',
  },
  {
    id: 'a705',
    code: '705',
    label: 'Prestations de services',
    parentId: null,
    isPostable: true,
    isArchived: false,
    role: 'DEFAULT_REVENUE',
  },
  {
    id: 'a41',
    code: '41',
    label: 'Clients et comptes rattachés',
    parentId: null,
    isPostable: false,
    isArchived: false,
    role: null,
  },
];
const journals = [{ id: 'jod', code: 'OD', label: 'Opérations diverses', type: 'general' }];
const years = [
  {
    id: 'y',
    year: 2027,
    startDate: '2027-01-01',
    endDate: '2027-12-31',
    periods: [
      { id: 'p1', month: 1, startDate: '2027-01-01', endDate: '2027-01-31', status: 'open' },
    ],
  },
];
const postedEntry = {
  id: 'e1',
  number: 'OD-2027-0001',
  status: 'posted',
  date: '2027-01-15',
  label: 'Facture 12',
  journal: journals[0],
  totalDebit: '100.000',
  totalCredit: '100.000',
  postedAt: '2027-01-15T10:00:00Z',
  reversesEntryId: null,
  reversesNumber: null,
  reversedById: null,
  reversedByNumber: null,
  lines: [
    {
      id: 'l1',
      accountId: 'a411',
      accountCode: '4111',
      accountLabel: 'Clients',
      debit: '100.000',
      credit: null,
      label: null,
    },
    {
      id: 'l2',
      accountId: 'a705',
      accountCode: '705',
      accountLabel: 'Prestations',
      debit: null,
      credit: '100.000',
      label: null,
    },
  ],
};

function api(extra: Record<string, unknown> = {}) {
  return (url: string) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
    if (path === '/auth/me') return { status: 200, body: me };
    if (path === '/company')
      return { status: 200, body: { id: 't1', name: 'TitanCore SUARL', matriculeFiscal: 'X' } };
    if (path === '/accounts') return { status: 200, body: accounts };
    if (path === '/journals') return { status: 200, body: journals };
    if (path === '/fiscal-years') return { status: 200, body: years };
    if (path in extra) return { status: 200, body: extra[path] };
    if (path === '/entries') return { status: 200, body: [] };
    return { status: 404, body: { status: 404 } };
  };
}

async function fillLine(
  user: ReturnType<typeof userEvent.setup>,
  n: number,
  code: string,
  side: 'Débit' | 'Crédit',
  amount: string,
) {
  const account = await screen.findByRole('combobox', { name: `Compte, Ligne ${n}` });
  await user.click(account);
  await user.type(account, code);
  await user.tab();
  const field = screen.getByRole('textbox', { name: `${side}, Ligne ${n}` });
  await user.clear(field);
  await user.type(field, amount);
  await user.tab();
}

describe('entry form', () => {
  it('W-016-01 an unbalanced entry shows the gap to the millime', async () => {
    renderApp('/ecritures/nouvelle', api());
    const user = userEvent.setup();
    await fillLine(user, 1, '4111', 'Débit', '100');
    await fillLine(user, 2, '705', 'Crédit', '99,999');
    expect(await screen.findByText('Écart 0,001 DT')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Compte, Ligne 1' })).toHaveValue('4111 Clients');
  });

  it('W-016-02 "Comptabiliser" is disabled until the entry balances', async () => {
    renderApp('/ecritures/nouvelle', api());
    const user = userEvent.setup();
    const post = await screen.findByRole('button', { name: 'Comptabiliser' });
    expect(post).toBeDisabled();
    await fillLine(user, 1, '4111', 'Débit', '100');
    await fillLine(user, 2, '705', 'Crédit', '90');
    expect(post).toBeDisabled();
    await fillLine(user, 2, '705', 'Crédit', '100');
    await waitFor(() => expect(post).toBeEnabled());
    expect(screen.getByText('Équilibrée')).toBeInTheDocument();
  });

  it('a new line is pre-filled with the amount that balances the entry', async () => {
    renderApp('/ecritures/nouvelle', api());
    const user = userEvent.setup();
    await fillLine(user, 1, '4111', 'Débit', '119');
    await fillLine(user, 2, '705', 'Crédit', '100');
    await user.click(screen.getByRole('button', { name: 'Ajouter une ligne' }));
    expect(screen.getByRole('textbox', { name: 'Crédit, Ligne 3' })).toHaveValue('19,000');
  });

  it('only postable accounts are offered', async () => {
    renderApp('/ecritures/nouvelle', api());
    const user = userEvent.setup();
    const account = await screen.findByRole('combobox', { name: 'Compte, Ligne 1' });
    await user.type(account, 'clients');
    const list = screen.getByRole('listbox');
    expect(within(list).getAllByRole('option')).toHaveLength(1);
    expect(within(list).getByText('4111')).toBeInTheDocument();
  });
});

describe('MoneyInput', () => {
  function Harness() {
    const [value, setValue] = useState<string | null>(null);
    return (
      <>
        <MoneyInput aria-label="Montant" value={value} onChange={setValue} />
        <output>{value ?? 'vide'}</output>
      </>
    );
  }

  it('W-016-03 accepts French input "1 234,5"', async () => {
    render(<Harness />);
    const user = userEvent.setup();
    const field = screen.getByLabelText('Montant');
    await user.type(field, '1 234,5');
    expect(screen.getByRole('status')).toHaveTextContent('1234.500');
    await user.tab();
    expect(field).toHaveValue('1 234,500');
  });

  it('marks text that is not an amount as invalid', async () => {
    render(<Harness />);
    const user = userEvent.setup();
    const field = screen.getByLabelText('Montant');
    await user.type(field, '12abc');
    expect(field).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('entry view', () => {
  it('W-016-04 "Extourner" shows on a posted entry, not on a draft', async () => {
    const draft = { ...postedEntry, id: 'e2', number: null, status: 'draft', postedAt: null };
    const { unmount } = renderApp('/ecritures/e1', api({ '/entries/e1': postedEntry }));
    expect(await screen.findByRole('heading', { name: 'OD-2027-0001' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Extourner' })).toBeInTheDocument();
    unmount();

    renderApp('/ecritures/e2', api({ '/entries/e2': draft }));
    expect(await screen.findByRole('button', { name: 'Comptabiliser' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Extourner' })).toBeNull();
  });

  it('a reversed entry links to its reversal instead of offering "Extourner"', async () => {
    const reversed = { ...postedEntry, reversedById: 'e3', reversedByNumber: 'OD-2027-0002' };
    renderApp('/ecritures/e1', api({ '/entries/e1': reversed }));
    expect(await screen.findByRole('link', { name: /OD-2027-0002/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Extourner' })).toBeNull();
  });

  describe('the invoice behind an entry', () => {
    const invoiceView = (source: string) => ({
      source,
      title: 'Facture',
      number: 'FA-2026-0417',
      date: '2027-01-15',
      seller: { name: 'GARAGE AUTO LAC SARL', mf: '1234567R/A/M/000', address: null },
      buyer: { name: 'TitanCore SUARL', mf: '7654321C/A/M/000', address: null },
      lines: [
        { label: 'Réparation', quantity: '1', unitPrice: '100.000', ht: '100.000', taxLabel: null },
      ],
      taxes: [],
      otherTaxes: [],
      totalHt: '100.000',
      totalTva: '0.000',
      stamp: '0.000',
      totalTtc: '100.000',
      withholding: null,
      net: '100.000',
      amountInWords: 'cent dinars',
      ttnRef: source === 'teif' ? 'TTN-REF-1' : null,
      cev: null,
      signed: source === 'teif',
      signingTime: null,
      missing: [],
    });

    it('W-191 a posted El Fatoora entry opens its invoice', async () => {
      const entry = { ...postedEntry, sourceType: 'teif', importId: 'imp1' };
      renderApp(
        '/ecritures/e1',
        api({
          '/entries/e1': entry,
          '/entries/e1/invoice': { view: invoiceView('teif'), source: 'teif' },
        }),
      );
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Voir la facture' }));
      const dialog = await screen.findByRole('dialog', { name: 'Facture FA-2026-0417' });
      expect(within(dialog).getByText('TTN-REF-1')).toBeInTheDocument();
      expect(within(dialog).getByRole('link', { name: 'Télécharger le XML' })).toHaveAttribute(
        'href',
        '/api/imports/imp1/file',
      );
      expect(within(dialog).getByRole('button', { name: 'Imprimer' })).toBeInTheDocument();
    });

    it('W-192 a reduced invoice says how it was rebuilt', async () => {
      const entry = { ...postedEntry, sourceType: 'quick-sale', importId: null };
      renderApp(
        '/ecritures/e1',
        api({
          '/entries/e1': entry,
          '/entries/e1/invoice': { view: invoiceView('reduced'), source: 'reduced' },
        }),
      );
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Voir la facture' }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText(/reconstituée à partir de l’écriture/)).toBeInTheDocument();
    });

    it('W-193 a manual entry has no invoice to show', async () => {
      renderApp('/ecritures/e1', api({ '/entries/e1': { ...postedEntry, sourceType: null } }));
      expect(await screen.findByRole('heading', { name: 'OD-2027-0001' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Voir la facture' })).toBeNull();
    });
  });
});
