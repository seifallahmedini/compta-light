import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { buildTrialBalance, type FiscalYear } from '@compta/domain';
import { me, renderApp } from '../../test/render';
import { defaultRange, presets } from './range';

const year: FiscalYear = {
  id: 'y',
  year: 2027,
  startDate: '2027-01-01',
  endDate: '2027-12-31',
  periods: [
    { id: 'p1', month: 1, startDate: '2027-01-01', endDate: '2027-01-31', status: 'open' },
    { id: 'p2', month: 2, startDate: '2027-02-01', endDate: '2027-02-28', status: 'open' },
  ],
};
const accounts = [
  {
    id: 'a4111',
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
    role: null,
  },
];
const tb = buildTrialBalance(
  [
    {
      accountId: 'a4111',
      code: '4111',
      label: 'Clients',
      opening: '0',
      debit: '1190',
      credit: '0',
    },
    {
      accountId: 'a705',
      code: '705',
      label: 'Prestations de services',
      opening: '0',
      debit: '0',
      credit: '1190',
    },
  ],
  { from: '2027-01-01', to: '2027-12-31' },
);
const ledger = {
  from: '2027-01-01',
  to: '2027-12-31',
  account: { id: 'a4111', code: '4111', label: 'Clients', isPostable: true },
  opening: '0.000',
  lines: [
    {
      entryId: 'e1',
      number: 'VT-2027-0001',
      date: '2027-01-10',
      journalCode: 'VT',
      accountCode: '4111',
      label: 'Facture 1',
      debit: '1190.000',
      credit: null,
      balance: '1190.000',
    },
  ],
  totalDebit: '1190.000',
  totalCredit: '0.000',
  closing: '1190.000',
};
const entry = {
  id: 'e1',
  number: 'VT-2027-0001',
  status: 'posted',
  date: '2027-01-10',
  label: 'Facture 1',
  journal: { id: 'jvt', code: 'VT', label: 'Ventes' },
  totalDebit: '1190.000',
  totalCredit: '1190.000',
  postedAt: '2027-01-10T10:00:00Z',
  reversesEntryId: null,
  reversesNumber: null,
  reversedById: null,
  reversedByNumber: null,
  lines: [
    {
      id: 'l1',
      accountId: 'a4111',
      accountCode: '4111',
      accountLabel: 'Clients',
      debit: '1190.000',
      credit: null,
      label: null,
    },
    {
      id: 'l2',
      accountId: 'a705',
      accountCode: '705',
      accountLabel: 'Prestations',
      debit: null,
      credit: '1190.000',
      label: null,
    },
  ],
};

const api =
  (years: FiscalYear[] = [year]) =>
  (url: string) => {
    const u = new URL(url, 'http://x');
    const path = u.pathname.replace(/^\/api/, '');
    const body: Record<string, unknown> = {
      '/auth/me': me,
      '/company': { id: 't1', name: 'TitanCore SUARL', matriculeFiscal: 'X' },
      '/fiscal-years': years,
      '/accounts': accounts,
      '/journals': [{ id: 'jvt', code: 'VT', label: 'Ventes' }],
      '/reports/trial-balance': tb,
      '/reports/general-ledger': ledger,
      '/entries/e1': entry,
    };
    return path in body
      ? { status: 200, body: body[path] }
      : { status: 404, body: { status: 404 } };
  };

describe('report period', () => {
  it('offers the fiscal year, then each month', () => {
    expect(presets([year]).map((p) => p.label)).toEqual([
      'Exercice 2027',
      'Janvier 2027',
      'Février 2027',
    ]);
  });

  it('defaults to the fiscal year containing today, else the latest one', () => {
    expect(defaultRange([year], '2027-06-15')).toEqual({ from: '2027-01-01', to: '2027-12-31' });
    expect(defaultRange([year], '2029-03-01')).toEqual({ from: '2027-01-01', to: '2027-12-31' });
    expect(defaultRange([], '2029-03-01')).toEqual({ from: '2029-01-01', to: '2029-12-31' });
  });
});

describe('reports', () => {
  it('W-018-01 drills down from the balance to the grand livre to the entry', async () => {
    renderApp('/etats/balance?du=2027-01-01&au=2027-12-31', api());
    const user = userEvent.setup();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('Total classe 4')).toBeInTheDocument();
    expect(screen.getByText('Débit et crédit égaux')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Ouvrir le grand livre du compte 4111' }));
    expect(await screen.findByRole('heading', { name: 'Grand livre' })).toBeInTheDocument();
    expect(await screen.findByText('Solde au 01/01/2027')).toBeInTheDocument();
    expect(screen.getAllByText('1 190,000 D').length).toBeGreaterThan(0);
    expect(screen.getByRole('combobox', { name: 'Compte' })).toHaveValue('4111 Clients');

    await user.click(screen.getByRole('link', { name: 'Ouvrir l’écriture VT-2027-0001' }));
    expect(await screen.findByRole('heading', { name: 'VT-2027-0001' })).toBeInTheDocument();
  });

  it('links the CSV export to the same period', async () => {
    renderApp('/etats/balance?du=2027-02-01&au=2027-02-28', api());
    const link = await screen.findByRole('link', { name: 'Exporter en CSV' });
    expect(link).toHaveAttribute(
      'href',
      '/api/reports/trial-balance?from=2027-02-01&to=2027-02-28&format=csv',
    );
    expect(screen.getByRole('link', { name: 'Exporter en PDF' })).toHaveAttribute(
      'href',
      '/api/reports/trial-balance?from=2027-02-01&to=2027-02-28&format=pdf',
    );
    expect(screen.getByLabelText('Période')).toHaveValue('2027-02-01_2027-02-28');
  });

  it('asks to open a fiscal year when there is none', async () => {
    renderApp('/etats/balance', api([]));
    expect(await screen.findByRole('link', { name: 'Ouvrir un exercice' })).toBeInTheDocument();
  });
});
