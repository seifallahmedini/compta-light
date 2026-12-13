import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { DocumentProposal, DocumentView } from '@compta/domain';
import { me, renderApp } from '../../test/render';

const accounts = [
  ['a604', '604', 'Achats d’études et de prestations de services'],
  ['a606', '606', 'Achats non stockés'],
  ['a626', '626', 'Frais postaux et de télécommunications'],
  ['a6257', '6257', 'Réceptions'],
  ['a6281', '6281', 'Cotisations'],
  ['a705', '705', 'Études et prestations de services'],
].map(([id, code, label]) => ({
  id,
  code,
  label,
  isPostable: true,
  isArchived: false,
  parentId: null,
  role: null,
}));
const system = [
  { role: 'DEFAULT_EXPENSE', accountId: 'a604' },
  { role: 'DEFAULT_REVENUE', accountId: 'a705' },
];

const field = <T,>(value: T, confidence: 'high' | 'medium' | 'low' = 'high', source = 'text') =>
  ({ value, confidence, source }) as {
    value: T;
    confidence: 'high' | 'medium' | 'low';
    source: 'text';
  };

const proposal = (over: Partial<DocumentProposal> = {}): DocumentProposal => ({
  kind: 'purchase',
  partnerId: 'p1',
  partnerName: field('Tunisie Télécom', 'high', 'memory'),
  partnerMf: field('1111111AAM000'),
  date: field('2026-11-18'),
  reference: field('TT-88120'),
  totalTtc: field('120.000'),
  taxCode: field('TVA19', 'medium', 'memory'),
  stamp: { value: true, confidence: 'high', source: 'text' },
  accountId: field('a626', 'medium', 'memory'),
  categoryCode: 'TELECOM',
  rsCode: null,
  missing: [],
  unsure: [],
  ready: true,
  ...over,
});

const doc = (p: DocumentProposal | undefined, over: Partial<DocumentView> = {}): DocumentView => ({
  id: 'd1ab0000',
  kind: 'receipt',
  status: 'inbox',
  originalName: 'facture-tt.pdf',
  mime: 'application/pdf',
  size: 10,
  suggestions: {},
  importId: null,
  entryId: null,
  bankLineId: null,
  entry: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  proposal: p,
  ...over,
});

function server(docs: DocumentView[]) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const handler = (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') calls.push({ url, body: JSON.parse(String(init.body ?? '{}')) });
    if (url.endsWith('/auth/me')) return { status: 200, body: me };
    if (url.endsWith('/accounts')) return { status: 200, body: accounts };
    if (url.endsWith('/settings/system-accounts')) return { status: 200, body: system };
    if (url.endsWith('/documents?status=inbox')) return { status: 200, body: docs };
    if (url.endsWith('/documents/missing')) return { status: 200, body: [] };
    if (url.endsWith('/owner/ai-settings')) {
      return {
        status: 200,
        body: { available: false, enabled: false, enabledAt: null, enabledBy: null },
      };
    }
    if (/\/confirm$/.test(url)) return { status: 200, body: { ...docs[0], status: 'linked' } };
    return { status: 404, body: { status: 404 } };
  };
  return { handler, calls };
}
const sent = (calls: { url: string; body: Record<string, unknown> }[]) =>
  calls.find((c) => c.url.endsWith('/confirm'))?.body as {
    input: Record<string, unknown>;
    post: boolean;
    remember: boolean;
  };

afterEach(() => localStorage.clear());

describe('one-tap confirm', () => {
  it('W-701 a ready proposal shows the slip, and Valider books it with the supplier', async () => {
    const { handler, calls } = server([doc(proposal())]);
    renderApp('/gerant/documents', handler);
    const user = userEvent.setup();
    const slip = await screen.findByRole('region', { name: 'À valider' });
    expect(within(slip).getByText('Tunisie Télécom')).toBeInTheDocument();
    expect(within(slip).getByText('120,000 DT')).toBeInTheDocument();
    expect(within(slip).getByText('18 novembre 2026')).toBeInTheDocument();
    expect(await within(slip).findByText('Téléphone et internet')).toBeInTheDocument();
    await user.click(within(slip).getByRole('button', { name: 'Valider' }));
    await waitFor(() => expect(sent(calls)).toBeTruthy());
    expect(sent(calls)).toMatchObject({
      post: true,
      remember: false,
      input: {
        partnerId: 'p1',
        reference: 'TT-88120',
        totalTtc: '120.000',
        stamp: '1.000',
        lines: [{ accountId: 'a626', ht: '100.000', taxCode: 'TVA19' }],
      },
    });
  });

  it('W-731 our own invoice in dollars opens as a sale, asking for the dinar amount', async () => {
    const { handler } = server([
      doc(
        proposal({
          kind: 'sale',
          partnerId: null,
          partnerName: field('Globex Corporation', 'high', 'ai'),
          totalTtc: null,
          currency: 'USD',
          taxCode: field('TVA0'),
          missing: ['totalTtc'],
          ready: false,
        }),
        {
          suggestions: {
            totalTtc: { value: '4670.000', text: 'Balance Due 4,670.000 USD' },
            currency: { value: 'USD', text: 'Balance Due 4,670.000 USD' },
            direction: { value: 'sale', text: 'Tax Id' },
            notes: ['FOREIGN_CURRENCY'],
          },
        },
      ),
    ]);
    renderApp('/gerant/documents', handler);
    expect(await screen.findByRole('radio', { name: 'Une vente' })).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Client' })).toHaveValue('Globex Corporation');
    expect(
      screen.getByText(/Facture en USD : 4 670,000 USD lus\. Saisissez le montant en dinars/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'À valider' })).toBeNull();
    expect(screen.getByLabelText(/Montant total/)).toHaveValue('');
  });

  it('W-702 values to check are marked', async () => {
    const { handler } = server([
      doc(proposal({ date: field('2026-11-18', 'medium', 'ai'), taxCode: field('TVA19', 'high') })),
    ]);
    renderApp('/gerant/documents', handler);
    const slip = await screen.findByRole('region', { name: 'À valider' });
    const dateRow = within(slip).getByText('18 novembre 2026').closest('.slip-row')!;
    expect(within(dateRow as HTMLElement).getByText('à vérifier')).toBeInTheDocument();
    const numberRow = within(slip).getByText('TT-88120').closest('.slip-row')!;
    expect(within(numberRow as HTMLElement).queryByText('à vérifier')).toBeNull();
  });

  it('W-703 something missing or unsure opens the form', async () => {
    const { handler } = server([
      doc(
        proposal({
          totalTtc: field('12.500', 'low', 'ai'),
          unsure: ['totalTtc'],
          ready: false,
        }),
      ),
    ]);
    renderApp('/gerant/documents', handler);
    expect(await screen.findByText(/n’ont pas pu être lues avec certitude/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'À valider' })).toBeNull();
    expect(screen.getByText('À vérifier sur le document')).toBeInTheDocument();
  });

  it('W-704 Modifier opens the form with the proposal’s values', async () => {
    const { handler } = server([doc(proposal())]);
    renderApp('/gerant/documents', handler);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Modifier' }));
    expect(screen.getByLabelText('Fournisseur')).toHaveValue('Tunisie Télécom');
    expect(screen.getByLabelText('Numéro de la facture')).toHaveValue('TT-88120');
    expect(screen.getByLabelText('Date de la facture')).toHaveValue('2026-11-18');
    expect(
      screen.getByText('Fournisseur déjà connu : sa catégorie et son taux sont repris.'),
    ).toBeInTheDocument();
  });

  it('W-705 categories are in plain words, any account stays possible', async () => {
    const { handler, calls } = server([doc(proposal())]);
    renderApp('/gerant/documents', handler);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Modifier' }));
    const select = await screen.findByLabelText('Classée en');
    await waitFor(() => expect(select).toHaveDisplayValue('Téléphone et internet'));
    await user.selectOptions(select, 'Repas et réceptions');
    await user.click(screen.getByRole('button', { name: 'Enregistrer la dépense' }));
    await waitFor(() => expect(sent(calls)).toBeTruthy());
    expect(sent(calls).input).toMatchObject({ lines: [{ accountId: 'a6257' }] });
    await user.selectOptions(select, 'Autre compte…');
    expect(screen.getByRole('combobox', { name: 'Compte' })).toBeInTheDocument();
  });

  it('W-706 a new supplier is remembered unless unticked', async () => {
    const { handler, calls } = server([
      doc(
        proposal({
          partnerId: null,
          partnerName: field('Papeterie du Lac'),
          accountId: field('a604', 'medium', 'default'),
          categoryCode: 'LOGICIELS',
        }),
      ),
    ]);
    renderApp('/gerant/documents', handler);
    const user = userEvent.setup();
    const slip = await screen.findByRole('region', { name: 'À valider' });
    expect(within(slip).getByText('Nouveau fournisseur, il sera ajouté')).toBeInTheDocument();
    await user.click(within(slip).getByRole('button', { name: 'Modifier' }));
    expect(screen.getByLabelText('Retenir pour ce fournisseur')).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Enregistrer la dépense' }));
    await waitFor(() => expect(sent(calls)).toBeTruthy());
    expect(sent(calls)).toMatchObject({
      remember: true,
      input: { partnerId: null, partnerName: 'Papeterie du Lac' },
    });
  });

  it('W-707 a ticket without a number gets a reference of its own', async () => {
    const { handler, calls } = server([
      doc(proposal({ reference: null, missing: ['reference'], date: field('2026-12-04') })),
    ]);
    renderApp('/gerant/documents', handler);
    const user = userEvent.setup();
    const slip = await screen.findByRole('region', { name: 'À valider' });
    expect(within(slip).getByText('Sans numéro')).toBeInTheDocument();
    await user.click(within(slip).getByRole('button', { name: 'Valider' }));
    await waitFor(() => expect(sent(calls)).toBeTruthy());
    expect(sent(calls).input.reference).toBe('Ticket du 4 décembre 2026 (d1ab)');
  });

  it('W-708 the slip can be kept as a draft', async () => {
    const { handler, calls } = server([doc(proposal())]);
    renderApp('/gerant/documents', handler);
    const user = userEvent.setup();
    const slip = await screen.findByRole('region', { name: 'À valider' });
    await user.click(within(slip).getByRole('button', { name: 'Garder en brouillon' }));
    await waitFor(() => expect(sent(calls)?.post).toBe(false));
  });
});
