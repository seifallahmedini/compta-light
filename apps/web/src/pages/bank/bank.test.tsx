import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { me, renderApp } from '../../test/render';

const uuid = (n: string) => `00000000-0000-4000-8000-${n.padStart(12, '0')}`;
const acc = (code: string, label: string, isPostable = true) => ({
  id: uuid(code),
  code,
  label,
  parentId: null,
  isPostable,
  isArchived: false,
  role: null,
});
const preview = {
  importId: 'imp1',
  fileName: 'releve.pdf',
  statement: {
    bank: 'BIAT',
    accountNumber: 'A8 59 12255 2',
    iban: 'TN5908000000099999999912',
    currency: 'USD',
    periodFrom: '2027-03-01',
    periodTo: '2027-03-31',
    holder: 'TITANCORE SUARL',
    openingBalance: '16404.000',
    closingBalance: '5294.000',
  },
  bankAccount: null,
  suggestedName: 'BIAT USD 2552',
  lines: [
    {
      date: '2027-03-19',
      valueDate: '2027-03-19',
      label: 'ACHAT NEGOCIE SUR LE MARCHE',
      reference: 'FT1',
      amount: '-16000.000',
      alreadyImported: false,
    },
    {
      date: '2027-03-20',
      valueDate: '2027-03-23',
      label: 'VIREMENT ETRANGER RECU',
      reference: 'FT2',
      amount: '4890.000',
      alreadyImported: false,
    },
  ],
  newLines: 2,
  previousClosing: null,
  review: ['NEW_ACCOUNT', 'CURRENCY'],
};

function api() {
  const confirmed: unknown[] = [];
  let accounts: unknown[] = [];
  const handler = (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
    if (path === '/imports/bank') return { status: 201, body: preview };
    if (path === '/imports/imp1/confirm-bank') {
      confirmed.push(JSON.parse(String(init!.body)));
      accounts = [
        {
          id: 'b1',
          name: 'BIAT USD 2552',
          bank: 'BIAT',
          iban: preview.statement.iban,
          currency: 'USD',
          accountCode: '5322',
          accountLabel: 'BIAT USD',
          lines: 2,
          unmatched: 2,
          statementBalance: '5294.000',
          statementDate: '2027-03-31',
        },
      ];
      return { status: 201, body: { bankAccountId: 'b1', added: 2, skipped: 0 } };
    }
    const body: Record<string, unknown> = {
      '/auth/me': me,
      '/company': { id: 't1', name: 'TitanCore SUARL', matriculeFiscal: 'X' },
      '/accounts': [
        acc('532', 'Banques', false),
        acc('5321', 'Comptes en dinars'),
        acc('5322', 'BIAT USD'),
        acc('604', 'Achats'),
      ],
      '/bank-accounts': accounts,
      '/bank-accounts/b1/lines': [
        {
          id: 'l1',
          date: '2027-03-20',
          valueDate: '2027-03-23',
          label: 'VIREMENT ETRANGER RECU',
          reference: 'FT2',
          amount: '4890.000',
          status: 'unmatched',
        },
      ],
    };
    return path in body
      ? { status: 200, body: body[path] }
      : { status: 404, body: { status: 404 } };
  };
  return { handler, confirmed };
}

describe('bank page', () => {
  it('previews a USD statement and creates the account on the chosen ledger account', async () => {
    const { handler, confirmed } = api();
    const { container } = renderApp('/banque', handler);
    const user = userEvent.setup();
    await screen.findByText(/Aucun compte bancaire/);
    await user.upload(
      container.querySelector('input[type=file]') as HTMLInputElement,
      new File(['%PDF'], 'releve.pdf', { type: 'application/pdf' }),
    );

    const card = await screen.findByRole('article', { name: 'releve.pdf' });
    expect(within(card).getByText('Nouveau compte bancaire')).toBeInTheDocument();
    expect(within(card).getByText('16 404,00 USD')).toBeInTheDocument();
    expect(within(card).getByText('16 000,00')).toBeInTheDocument();
    expect(
      within(card).getByText(/Compte en USD : les montants restent dans cette devise/),
    ).toBeInTheDocument();
    const go = within(card).getByRole('button', { name: 'Importer 2 opérations' });
    expect(go).toBeDisabled();

    const ledger = within(card).getByRole('combobox', { name: 'Compte comptable' });
    await user.type(ledger, '5322');
    await user.tab();
    expect(go).toBeEnabled();
    await user.click(go);
    await waitFor(() =>
      expect(confirmed).toEqual([{ accountId: uuid('5322'), name: 'BIAT USD 2552' }]),
    );
    expect(await screen.findByText('2 opérations importées.')).toBeInTheDocument();
    expect(await screen.findByText('2 opérations à rapprocher')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Rapprocher' })).toBeInTheDocument();
  });
});
