import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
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
  acc('4011', 'Fournisseurs'),
  acc('604', 'Achats de prestations'),
  acc('615', 'Entretien et réparations'),
  acc('43666', 'TVA déductible'),
  acc('6654', 'Timbre'),
];
const system = [
  ['SUPPLIERS', '4011'],
  ['DEFAULT_EXPENSE', '604'],
  ['TVA_DEDUCTIBLE', '43666'],
  ['STAMP_DUTY_EXPENSE', '6654'],
].map(([role, code]) => ({ role, accountId: uuid(code!), code, label: code }));
const preview = {
  importId: 'imp1',
  fileName: 'facture.xml',
  invoice: {
    version: '1.8.8',
    documentType: 'I-11',
    number: 'FA-2026-0417',
    date: '2027-01-15',
    supplier: {
      identifier: '1234567RAM000',
      identifierType: 'I-01',
      name: 'GARAGE AUTO LAC SARL',
      address: 'Route de la Marsa, 2045 Tunis',
    },
    buyer: { identifier: '7654321CAM000', identifierType: 'I-01', name: 'TITANCORE SUARL' },
    lines: [
      {
        label: 'Réparation carrosserie',
        ht: '1000.000',
        taxCode: 'TVA19',
        rateBp: 1900,
        quantity: '1',
        unitPrice: '1000.000',
      },
    ],
    otherTaxes: [],
    totalHt: '1000.000',
    totalTtc: '1191.000',
    stamp: '1.000',
    taxes: [{ code: 'TVA19', rateBp: 1900, base: '1000.000', amount: '190.000' }],
    ttnRef: '0123456789012345678901234567',
    referenceDate: '2027-01-15T10:32',
    cev: null,
    signed: true,
    signingTime: null,
  },
  supplier: {
    id: null,
    name: 'GARAGE AUTO LAC SARL',
    matriculeFiscal: '1234567RAM000',
    hasDefaultAccount: false,
  },
  input: {
    kind: 'purchase',
    date: '2027-01-15',
    reference: 'FA-2026-0417',
    partnerId: null,
    partnerName: 'GARAGE AUTO LAC SARL',
    lines: [{ accountId: uuid('604'), label: 'Réparation', ht: '1000.000', taxCode: 'TVA19' }],
    stamp: '1.000',
    rsCode: null,
    totalTtc: '1191.000',
  },
  review: ['DEFAULT_ACCOUNT', 'SUPPLIER_NEW'],
};

function api(uploadStatus = 201) {
  const confirmed: unknown[] = [];
  const handler = (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
    if (path === '/imports/teif') {
      expect(init?.body).toBeInstanceOf(FormData);
      return uploadStatus === 201
        ? { status: 201, body: preview }
        : {
            status: 422,
            body: {
              status: 422,
              title:
                'Cette facture est adressée au matricule 1111111AAM000, pas à celui de votre société',
            },
          };
    }
    if (path === '/imports/imp1/confirm') {
      confirmed.push(JSON.parse(String(init!.body)));
      return { status: 201, body: { entryId: 'e9' } };
    }
    const body: Record<string, unknown> = {
      '/auth/me': me,
      '/company': { id: 't1', name: 'TitanCore SUARL', matriculeFiscal: 'X' },
      '/accounts': accounts,
      '/settings/system-accounts': system,
      '/tax-rates': TAX_RATES,
      '/imports': [],
      '/entries/e9': { id: 'e9', number: 'AC-2027-0001', status: 'posted' },
    };
    return path in body
      ? { status: 200, body: body[path] }
      : { status: 404, body: { status: 404 } };
  };
  return { handler, confirmed };
}

const xml = () => new File(['<TEIF/>'], 'facture.xml', { type: 'text/xml' });
const fileInput = async (container: HTMLElement) => {
  await screen.findByRole('heading', { name: 'Importer des factures El Fatoora' });
  return container.querySelector('input[type=file]') as HTMLInputElement;
};

describe('TEIF import screen', () => {
  it('shows the invoice before anything is created, then posts it with the chosen account', async () => {
    const { handler, confirmed } = api();
    const { container } = renderApp('/ecritures/import', handler);
    const user = userEvent.setup();
    await user.upload(await fileInput(container), xml());

    const card = await screen.findByRole('article', { name: 'GARAGE AUTO LAC SARL, FA-2026-0417' });
    expect(within(card).getByText('1234567R/A/M/000')).toBeInTheDocument();
    expect(within(card).getByText('Nouveau fournisseur')).toBeInTheDocument();
    expect(within(card).getByText(/vérifiez le compte proposé/)).toBeInTheDocument();
    expect(within(card).getByText('1 191,000')).toBeInTheDocument();
    expect(within(card).getByText('FA-2026-0417 du 15/01/2027')).toBeInTheDocument();
    expect(
      within(card).getByRole('checkbox', {
        name: 'Retenir ce compte pour ce fournisseur',
      }),
    ).toBeChecked();

    const account = within(card).getByRole('combobox', { name: /Compte de charges/ });
    await user.clear(account);
    await user.type(account, '615');
    await user.tab();
    expect(within(card).queryByText(/vérifiez le compte proposé/)).toBeNull();

    await user.click(within(card).getByRole('button', { name: 'Voir l’écriture générée' }));
    const entry = within(card).getByRole('table', { name: 'Écriture générée' });
    expect(within(entry).getByText('Réparation')).toBeInTheDocument();
    expect(within(entry).getAllByText('615')).toHaveLength(1);

    await user.click(within(card).getByRole('button', { name: 'Comptabiliser' }));
    await waitFor(() => expect(confirmed).toHaveLength(1));
    expect(confirmed[0]).toEqual({ accountId: uuid('615'), rememberAccount: true, post: true });
    const done = await screen.findByRole('article', { name: 'GARAGE AUTO LAC SARL, FA-2026-0417' });
    await within(done).findByText('Comptabilisée : AC-2027-0001');
    expect(within(done).getByRole('link', { name: 'Ouvrir l’écriture' })).toHaveAttribute(
      'href',
      '/ecritures/e9',
    );
  });

  it('explains why a file is refused', async () => {
    const { handler } = api(422);
    const { container } = renderApp('/ecritures/import', handler);
    await userEvent.setup().upload(await fileInput(container), xml());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Fichier refusé : Cette facture est adressée au matricule 1111111AAM000',
    );
  });

  it('books every checked invoice with "Tout comptabiliser"', async () => {
    const { handler, confirmed } = api();
    const { container } = renderApp('/ecritures/import', handler);
    const user = userEvent.setup();
    const input = await fileInput(container);
    await user.upload(input, [xml(), new File(['<TEIF/>'], 'b.xml', { type: 'text/xml' })]);
    expect(await screen.findByText('2 factures à valider')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tout comptabiliser' }));
    await waitFor(() => expect(confirmed).toHaveLength(2));
    expect(confirmed.every((c) => (c as { post: boolean }).post)).toBe(true);
  });

  it('W-161 "Voir la facture" shows the supplier’s invoice as issued', async () => {
    const { container } = renderApp('/ecritures/import', api().handler);
    const user = userEvent.setup();
    await user.upload(await fileInput(container), xml());
    const card = await screen.findByRole('article', { name: 'GARAGE AUTO LAC SARL, FA-2026-0417' });
    await user.click(within(card).getByRole('button', { name: 'Voir la facture' }));
    const dialog = screen.getByRole('dialog', { name: 'Facture FA-2026-0417' });
    const doc = within(dialog).getByRole('article', { name: 'Facture FA-2026-0417' });
    expect(within(doc).getByText('GARAGE AUTO LAC SARL')).toBeInTheDocument();
    expect(within(doc).getByText('Route de la Marsa, 2045 Tunis')).toBeInTheDocument();
    expect(within(doc).getByText('Réparation carrosserie')).toBeInTheDocument();
    expect(within(doc).getByText('0123456789012345678901234567')).toBeInTheDocument();
    expect(within(doc).getByText('Signée électroniquement')).toBeInTheDocument();
  });

  it('W-162 the dialog prints only the invoice and links to the XML', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      expect(document.documentElement).toHaveClass('printing-invoice');
    });
    const { container } = renderApp('/ecritures/import', api().handler);
    const user = userEvent.setup();
    await user.upload(await fileInput(container), xml());
    const card = await screen.findByRole('article', { name: 'GARAGE AUTO LAC SARL, FA-2026-0417' });
    await user.click(within(card).getByRole('button', { name: 'Voir la facture' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Imprimer' }));
    expect(print).toHaveBeenCalledOnce();
    expect(document.documentElement).not.toHaveClass('printing-invoice');
    expect(within(dialog).getByRole('link', { name: 'Télécharger le XML' })).toHaveAttribute(
      'href',
      '/api/imports/imp1/file',
    );
    print.mockRestore();
  });
});
