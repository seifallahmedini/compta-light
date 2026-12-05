import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { TAX_RATES } from '@compta/domain';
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
const accounts = [
  acc('4111', 'Clients'),
  acc('4011', 'Fournisseurs'),
  acc('705', 'Prestations de services'),
  acc('604', 'Achats de prestations'),
  acc('436711', 'TVA collectée'),
  acc('43666', 'TVA déductible'),
  acc('437', 'Timbre collecté'),
  acc('6654', 'Droits de timbre'),
  acc('432', 'RS à reverser'),
  acc('4341', 'RS subies'),
  acc('657', 'Arrondis'),
  acc('43662', 'TVA immobilisations'),
];
const roles: Record<string, string> = {
  CLIENTS: '4111',
  SUPPLIERS: '4011',
  DEFAULT_REVENUE: '705',
  DEFAULT_EXPENSE: '604',
  TVA_COLLECTED: '436711',
  TVA_DEDUCTIBLE: '43666',
  TVA_DEDUCTIBLE_FIXED_ASSETS: '43662',
  STAMP_DUTY_COLLECTED: '437',
  STAMP_DUTY_EXPENSE: '6654',
  RS_PAYABLE: '432',
  RS_RECEIVABLE: '4341',
  ROUNDING: '657',
};
const system = Object.entries(roles).map(([role, code]) => ({
  role,
  accountId: uuid(code),
  code,
  label: code,
}));
const supplier = {
  id: uuid('900'),
  kind: 'supplier',
  name: 'Cabinet Ben Ali',
  matriculeFiscal: '1234567RAM000',
  address: null,
  rsCode: 'RS_HON_3',
  isArchived: false,
};

const client = {
  id: uuid('901'),
  kind: 'client',
  name: 'Librairie Al Kitab',
  matriculeFiscal: null,
  address: 'Rue de Marseille, Tunis',
  rsCode: null,
  isArchived: false,
};

function api() {
  const posted: unknown[] = [];
  const handler = (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
    const body: Record<string, unknown> = {
      '/auth/me': me,
      '/company': { id: 't1', name: 'TitanCore SUARL', matriculeFiscal: 'X' },
      '/accounts': accounts,
      '/settings/system-accounts': system,
      '/tax-rates': TAX_RATES,
      '/partners': [supplier, client],
    };
    if (path === '/entries/quick') {
      posted.push(JSON.parse(String(init!.body)));
      return { status: 422, body: { status: 422, title: 'stop here', code: 'X' } };
    }
    return path in body
      ? { status: 200, body: body[path] }
      : { status: 404, body: { status: 404 } };
  };
  return { handler, posted };
}

describe('quick entry', () => {
  it('W-022-01 previews the generated entry before saving', async () => {
    renderApp('/ecritures/facture', api().handler);
    const user = userEvent.setup();
    const ht = await screen.findByRole('textbox', { name: 'Montant HT, Ligne 1' });
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Compte, Ligne 1' })).toHaveValue(
        '705 Prestations de services',
      ),
    );
    await user.type(ht, '1000');
    const preview = await screen.findByRole('table', { name: 'Écriture générée' });
    const rows = within(preview)
      .getAllByRole('row')
      .slice(1)
      .map((r) => r.textContent);
    expect(rows).toEqual([
      '4111Clients1 191,000',
      '705Prestations de services1 000,000',
      '436711TVA collectéeTVA19190,000',
      '437Timbre fiscal1,000',
    ]);
    expect(screen.getByText('Total TTC').nextSibling).toHaveTextContent('1 191,000');
  });

  it('a supplier brings its usual withholding, and the net to pay follows', async () => {
    const { handler, posted } = api();
    renderApp('/ecritures/facture?type=achat', handler);
    const user = userEvent.setup();
    const partner = await screen.findByRole('combobox', { name: 'Fournisseur' });
    await user.type(partner, 'ben ali');
    await user.keyboard('{Enter}');
    expect(screen.getByLabelText('Retenue à la source à opérer')).toHaveValue('RS_HON_3');
    expect(screen.getByText('Retenue habituelle de ce fournisseur')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Montant HT, Ligne 1' }), '1000');
    // RS 3 % of 1190 = 35.700; net 1191 - 35.700 = 1155.300.
    expect(await screen.findByText('Net à payer')).toBeInTheDocument();
    expect(screen.getByText('Net à payer').nextSibling).toHaveTextContent('1 155,300');

    await user.type(screen.getByLabelText('N° de facture'), 'NH-12');
    await user.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({
      kind: 'purchase',
      reference: 'NH-12',
      partnerId: supplier.id,
      rsCode: 'RS_HON_3',
      stamp: '1.000',
      lines: [{ accountId: uuid('604'), ht: '1000.000', taxCode: 'TVA19' }],
    });
  });

  it('explains a printed total that does not match', async () => {
    renderApp('/ecritures/facture', api().handler);
    const user = userEvent.setup();
    await user.type(await screen.findByRole('textbox', { name: 'Montant HT, Ligne 1' }), '1000');
    await user.type(screen.getByLabelText('Total TTC imprimé'), '1200');
    expect(await screen.findByText(/diffère de 9,000 DT/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comptabiliser' })).toBeDisabled();
  });

  describe('invoice preview', () => {
    const start = async () => {
      renderApp('/ecritures/facture', api().handler);
      const user = userEvent.setup();
      const ht = await screen.findByRole('textbox', { name: 'Montant HT, Ligne 1' });
      await waitFor(() =>
        expect(screen.getByRole('combobox', { name: 'Compte, Ligne 1' })).toHaveValue(
          '705 Prestations de services',
        ),
      );
      return { user, ht };
    };

    it('W-151 "Facture" shows the invoice, "Écriture" the generated entry', async () => {
      const { user, ht } = await start();
      await user.type(ht, '1000');
      expect(screen.getByRole('table', { name: 'Écriture générée' })).toBeInTheDocument();
      await user.click(screen.getByRole('radio', { name: 'Facture' }));
      expect(screen.getByRole('article', { name: /^Facture/ })).toBeInTheDocument();
      expect(screen.queryByRole('table', { name: 'Écriture générée' })).toBeNull();
      await user.click(screen.getByRole('radio', { name: 'Écriture' }));
      expect(screen.getByRole('table', { name: 'Écriture générée' })).toBeInTheDocument();
    });

    it('W-152 the invoice follows what is typed', async () => {
      const { user, ht } = await start();
      await user.click(screen.getByRole('radio', { name: 'Facture' }));
      await user.type(ht, '1000');
      await user.type(screen.getByLabelText('N° de facture'), 'FV-12');
      const doc = screen.getByRole('article', { name: 'Facture FV-12' });
      expect(within(doc).getByText('TitanCore SUARL')).toBeInTheDocument();
      expect(within(doc).getByText(/mille cent quatre-vingt-onze dinars/)).toBeInTheDocument();
      await user.clear(ht);
      await user.type(ht, '10000');
      await user.tab();
      expect(
        within(screen.getByRole('article', { name: 'Facture FV-12' })).getByText(
          /onze mille neuf cent un dinars/,
        ),
      ).toBeInTheDocument();
    });

    it('W-153 lists what the invoice is missing', async () => {
      const { user, ht } = await start();
      await user.click(screen.getByRole('radio', { name: 'Facture' }));
      await user.type(ht, '1000');
      await user.type(screen.getByRole('combobox', { name: 'Client' }), 'al kitab');
      await user.keyboard('{Enter}');
      const missing = await screen.findByRole('list', { name: 'Mentions manquantes' });
      expect(within(missing).getByText('Le matricule fiscal du client')).toBeInTheDocument();
      expect(within(missing).getByText('Le numéro de la facture')).toBeInTheDocument();
    });

    it('W-154 "Agrandir" opens the invoice full size', async () => {
      const { user, ht } = await start();
      await user.click(screen.getByRole('radio', { name: 'Facture' }));
      await user.type(ht, '1000');
      await user.click(screen.getByRole('button', { name: 'Agrandir la facture' }));
      const dialog = screen.getByRole('dialog', { name: 'Aperçu de la facture' });
      expect(within(dialog).getByRole('article', { name: /^Facture/ })).toBeInTheDocument();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});
