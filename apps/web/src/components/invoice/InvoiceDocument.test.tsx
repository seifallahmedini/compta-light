import type { InvoiceView } from '@compta/domain';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InvoiceDocument } from './InvoiceDocument';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const base: InvoiceView = {
  source: 'quick',
  title: 'Facture',
  number: 'FV-2027-012',
  date: '2027-01-20',
  seller: { name: 'Société Exemple SARL', mf: '7654321C/A/M/000', address: null },
  buyer: {
    name: 'Société Dar El Kitab',
    mf: '4567891D/A/M/000',
    address: 'Avenue Habib Bourguiba, Tunis',
  },
  lines: [
    {
      label: 'Prestations de services',
      quantity: null,
      unitPrice: null,
      ht: '1000.000',
      taxLabel: 'TVA 19 %',
    },
  ],
  taxes: [{ label: 'TVA 19 %', base: '1000.000', amount: '190.000' }],
  otherTaxes: [],
  totalHt: '1000.000',
  totalTva: '190.000',
  stamp: '1.000',
  totalTtc: '1191.000',
  withholding: { label: 'RS 3 % honoraires', amount: '30.000' },
  net: '1161.000',
  amountInWords: 'mille cent quatre-vingt-onze dinars',
  ttnRef: null,
  cev: null,
  signed: false,
  signingTime: null,
  missing: [],
};

describe('InvoiceDocument', () => {
  it('W-141 shows parties, lines, totals and the amount in words', () => {
    render(<InvoiceDocument view={base} />);
    const doc = screen.getByRole('article', { name: /Facture FV-2027-012/ });
    expect(within(doc).getByRole('heading', { name: 'Vendeur' })).toBeInTheDocument();
    expect(within(doc).getByRole('heading', { name: 'Client' })).toBeInTheDocument();
    expect(within(doc).getByText('Société Dar El Kitab')).toBeInTheDocument();
    expect(within(doc).getByText('MF 4567891D/A/M/000')).toBeInTheDocument();
    expect(within(doc).getByRole('table', { name: 'Lignes de la facture' })).toBeInTheDocument();
    expect(within(doc).getByText('1 191,000')).toBeInTheDocument();
    expect(within(doc).getByText('Net à payer')).toBeInTheDocument();
    expect(within(doc).getByText('1 161,000')).toBeInTheDocument();
    expect(within(doc).getByText(/mille cent quatre-vingt-onze dinars/)).toBeInTheDocument();
    expect(within(doc).getByText('Aperçu de contrôle')).toBeInTheDocument();
  });

  it('W-142 typed text is shown as text, never as HTML', () => {
    const evil = '<img src=x onerror="alert(1)">';
    const { container } = render(
      <InvoiceDocument
        view={{
          ...base,
          buyer: { ...base.buyer, name: evil },
          lines: [{ ...base.lines[0]!, label: evil }],
        }}
      />,
    );
    expect(screen.getAllByText(evil)).toHaveLength(2);
    expect(container.querySelector('img')).toBeNull();
  });

  it('W-143 a reduced view explains what it is', () => {
    render(<InvoiceDocument view={{ ...base, source: 'reduced' }} />);
    expect(screen.getByText(/reconstituée à partir de l’écriture/)).toBeInTheDocument();
  });

  it('W-144 optional parts are hidden when absent; TTN marks shown when present', () => {
    const { container, rerender } = render(
      <InvoiceDocument view={{ ...base, withholding: null, net: '1191.000' }} />,
    );
    expect(screen.queryByText('Net à payer')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    rerender(
      <InvoiceDocument
        view={{
          ...base,
          source: 'teif',
          ttnRef: '0123456789',
          cev: PNG,
          signed: true,
          withholding: null,
        }}
      />,
    );
    const img = screen.getByRole('img', { name: 'Cachet électronique visible (code QR TTN)' });
    expect(img.getAttribute('src')).toBe(`data:image/png;base64,${PNG}`);
    expect(screen.getByText('0123456789')).toBeInTheDocument();
    expect(screen.getByText('Signée électroniquement')).toBeInTheDocument();
  });

  it('W-145 lists missing mentions and keeps table headers', () => {
    render(<InvoiceDocument view={{ ...base, missing: ['BUYER_MF', 'NUMBER'] }} />);
    const list = screen.getByRole('list', { name: 'Mentions manquantes' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toContain('Montant HT');
  });
});
