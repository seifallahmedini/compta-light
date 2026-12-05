import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { me, renderApp } from '../../test/render';

const uuid = (n: string) => `00000000-0000-4000-8000-${n.padStart(12, '0')}`;
const acc = (code: string, label: string) => ({
  id: uuid(code),
  code,
  label,
  parentId: null,
  isPostable: true,
  isArchived: false,
  role: null,
});
const usdAccount = {
  id: 'b1',
  name: 'BIAT USD',
  bank: 'BIAT',
  iban: 'TN59',
  currency: 'USD',
  accountCode: '5324',
  accountLabel: 'Comptes en devises',
  lines: 1,
  unmatched: 1,
  statementBalance: '5294.000',
  statementDate: '2027-03-31',
};
const line = {
  id: 'l1',
  date: '2027-03-20',
  valueDate: '2027-03-23',
  label: 'VIREMENT ETRANGER RECU ACME',
  reference: 'FT2',
  amount: '4890.000',
  status: 'unmatched',
  entryId: null,
  entryNumber: null,
  amountTnd: null,
  rate: null,
};
const acme = {
  lineId: 'i1',
  entryId: 'e1',
  entryNumber: 'VT-2027-0003',
  date: '2027-03-01',
  label: 'Facture F-Acme',
  partnerId: 'p1',
  partnerName: 'Acme Inc',
  kind: 'receivable',
  amount: '15000.000',
};

function api() {
  const matched: unknown[] = [];
  const handler = (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
    if (path === '/bank-lines/l1/match') {
      matched.push(JSON.parse(String(init!.body)));
      return { status: 201, body: { entryId: 'e9', exchange: '159.000' } };
    }
    const body: Record<string, unknown> = {
      '/auth/me': me,
      '/company': { id: 't1', name: 'TitanCore SUARL', matriculeFiscal: 'X' },
      '/accounts': [
        acc('5324', 'Comptes en devises'),
        acc('6278', 'Frais bancaires'),
        acc('58', 'Virements internes'),
      ],
      '/settings/system-accounts': [
        { role: 'BANK_FEES', accountId: uuid('6278'), code: '6278', label: 'Frais' },
      ],
      '/bank-accounts': [usdAccount],
      '/bank-accounts/b1/lines': [line],
      '/bank-lines/l1/suggestions': {
        line: { ...line, currency: 'USD', accountName: 'BIAT USD', bankAccountId: 'b1' },
        rateHint: '3.09',
        suggestions: [{ item: acme, score: 144, reasons: ['AMOUNT_APPROX', 'NAME'] }],
        openItems: [acme],
        transfers: [],
      },
      '/entries/e9': { id: 'e9', number: 'BQ-2027-0002', status: 'posted' },
    };
    return path in body
      ? { status: 200, body: body[path] }
      : { status: 404, body: { status: 404 } };
  };
  return { handler, matched };
}

describe('bank matching panel', () => {
  it('settles a USD receipt at the entered rate and shows the exchange gain', async () => {
    const { handler, matched } = api();
    renderApp('/banque', handler);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Rapprocher' }));

    const panel = await screen.findByRole('complementary', { name: 'Rapprocher l’opération' });
    const rate = within(panel).getByLabelText('Cours : dinars pour 1 USD');
    await waitFor(() => expect(rate).toHaveValue('3.09'));
    expect(within(panel).getByText('15 110,100 DT')).toBeInTheDocument(); // 4 890 × 3,09

    await user.clear(rate);
    await user.type(rate, '3,1');
    expect(within(panel).getByText('15 159,000 DT')).toBeInTheDocument();
    expect(within(panel).getByText('Montant proche')).toBeInTheDocument();

    await user.click(within(panel).getAllByRole('checkbox', { name: /Acme Inc/ })[0]!);
    expect(within(panel).getByText('Gain de change de 159,000 DT')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Rapprocher et comptabiliser' }));
    await waitFor(() => expect(matched).toEqual([{ itemLineIds: ['i1'], rate: '3.1' }]));
    expect(await screen.findByText('Opération rapprochée : BQ-2027-0002.')).toBeInTheDocument();
  });
});
