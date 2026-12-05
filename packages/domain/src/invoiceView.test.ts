import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { invoiceViewFromQuick, invoiceViewFromTeif, type InvoiceParties } from './invoiceView.js';
import { parseTeif } from './teif/parse.js';
import { TAX_RATES } from './tax.js';
import { buildQuickEntry, type QuickEntryInput } from './templates.js';

const id = (name: string) => `00000000-0000-4000-8000-${name.padStart(12, '0')}`;
const codes: Record<string, string> = {
  [id('705')]: '705',
  [id('622')]: '622',
  [id('706')]: '706',
};
const labels: Record<string, string> = {
  [id('705')]: 'Ventes de marchandises',
  [id('706')]: 'Prestations de services',
  [id('622')]: 'Honoraires',
};
const system = {
  CLIENTS: id('4111'),
  SUPPLIERS: id('4011'),
  TVA_COLLECTED: id('436711'),
  TVA_DEDUCTIBLE: id('43666'),
  TVA_DEDUCTIBLE_FIXED_ASSETS: id('43662'),
  STAMP_DUTY_COLLECTED: id('437'),
  STAMP_DUTY_EXPENSE: id('6654'),
  RS_PAYABLE: id('432'),
  RS_RECEIVABLE: id('4341'),
  ROUNDING: id('657'),
};
const ctx = { rates: TAX_RATES, system, accountCode: (a: string) => codes[a] };

const company = { name: 'Société Exemple SARL', matriculeFiscal: '7654321CAM000' };
const darElKitab = {
  name: 'Société Dar El Kitab',
  matriculeFiscal: '4567891DAM000',
  address: 'Avenue Habib Bourguiba, Tunis',
};
const parties = (partner: InvoiceParties['partner'] = darElKitab): InvoiceParties => ({
  company,
  partner,
  accountLabel: (a) => labels[a] ?? null,
});

const input = (over: Partial<QuickEntryInput> = {}): QuickEntryInput => ({
  kind: 'sale',
  date: '2027-01-15',
  reference: 'F-001',
  partnerId: id('p1'),
  partnerName: darElKitab.name,
  lines: [{ accountId: id('705'), label: 'Livres scolaires', ht: '1000', taxCode: 'TVA19' }],
  stamp: '1',
  rsCode: null,
  totalTtc: null,
  ...over,
});
const view = (i: QuickEntryInput, p = parties()) =>
  invoiceViewFromQuick(i, buildQuickEntry(i, ctx), TAX_RATES, p);

describe('invoiceViewFromQuick', () => {
  it('U-111 sale: the company sells, the partner buys', () => {
    const v = view(input());
    expect(v.title).toBe('Facture');
    expect(v.number).toBe('F-001');
    expect(v.date).toBe('2027-01-15');
    expect(v.seller).toEqual({ name: company.name, mf: '7654321C/A/M/000', address: null });
    expect(v.buyer).toEqual({
      name: darElKitab.name,
      mf: '4567891D/A/M/000',
      address: darElKitab.address,
    });
  });

  it('U-112 purchase: the partner sells, the company buys', () => {
    const v = view(input({ kind: 'purchase' }));
    expect(v.seller.name).toBe(darElKitab.name);
    expect(v.buyer.name).toBe(company.name);
  });

  it('U-113 totals are the booked ones', () => {
    const i = input({
      kind: 'purchase',
      lines: [
        { accountId: id('622'), label: 'Honoraires janvier', ht: '800', taxCode: 'TVA19' },
        { accountId: id('706'), label: null, ht: '200', taxCode: 'TVA7' },
      ],
      rsCode: 'RS_HON_3',
    });
    const built = buildQuickEntry(i, ctx);
    const v = invoiceViewFromQuick(i, built, TAX_RATES, parties());
    expect(v.totalHt).toBe(built.totals.ht);
    expect(v.taxes.map((t) => [t.label, t.base, t.amount])).toEqual([
      ['TVA 19 %', '800.000', '152.000'],
      ['TVA 7 %', '200.000', '14.000'],
    ]);
    expect(v.totalTva).toBe('166.000');
    expect(v.stamp).toBe('1.000');
    expect(v.totalTtc).toBe(built.totals.ttc);
    expect(v.withholding).toEqual({
      label: expect.stringContaining('3 %'),
      amount: built.totals.withholding,
    });
    expect(v.net).toBe(built.totals.net);
    expect(v.otherTaxes).toEqual([]);
    expect(v.source).toBe('quick');
  });

  it('U-114 line labels: typed, or the account label', () => {
    const v = view(
      input({
        lines: [
          { accountId: id('705'), label: 'Livres scolaires', ht: '1000', taxCode: 'TVA19' },
          { accountId: id('706'), label: null, ht: '100', taxCode: 'TVA19' },
        ],
      }),
    );
    expect(v.lines.map((l) => [l.label, l.ht, l.taxLabel, l.quantity, l.unitPrice])).toEqual([
      ['Livres scolaires', '1000.000', 'TVA 19 %', null, null],
      ['Prestations de services', '100.000', 'TVA 19 %', null, null],
    ]);
  });

  it('U-115 total in words', () => {
    expect(view(input()).amountInWords).toBe('mille cent quatre-vingt-onze dinars');
  });

  it('U-116 missing mentions: client MF on a sale, no partner', () => {
    expect(view(input(), parties({ ...darElKitab, matriculeFiscal: null })).missing).toEqual([
      'BUYER_MF',
    ]);
    expect(view(input({ partnerId: null, partnerName: null }), parties(null)).missing).toEqual([
      'PARTNER',
    ]);
    expect(
      view(input({ kind: 'purchase' }), parties({ ...darElKitab, matriculeFiscal: null })).missing,
    ).toEqual(['SELLER_MF']);
  });

  it('U-117 nothing missing on a complete invoice', () => {
    expect(view(input()).missing).toEqual([]);
    expect(view(input({ kind: 'purchase' })).missing).toEqual([]);
  });
});

describe('invoiceViewFromTeif', () => {
  const teif = (name: string) =>
    parseTeif(readFileSync(new URL(`../test/fixtures/teif/${name}`, import.meta.url), 'utf8'));

  it('U-131 the supplier sells, lines and printed totals as in the file', () => {
    const v = invoiceViewFromTeif(teif('v188-simple.xml'));
    expect(v).toMatchObject({
      source: 'teif',
      title: 'Facture',
      number: 'FA-2026-0417',
      date: '2027-01-15',
      seller: {
        name: 'GARAGE AUTO LAC SARL',
        mf: '1234567R/A/M/000',
        address: 'Route de la Marsa, 2045 Tunis',
      },
      buyer: { name: 'TITANCORE SUARL', mf: '7654321C/A/M/000', address: null },
      totalHt: '61387.101',
      totalTva: '11561.899',
      stamp: '1.000',
      totalTtc: '72950.000',
      withholding: null,
      net: '72950.000',
      amountInWords: 'soixante-douze mille neuf cent cinquante dinars',
      missing: [],
    });
    expect(v.lines[0]).toEqual({
      label: 'Réparation carrosserie Hyundai i20',
      quantity: '1',
      unitPrice: '60852.101',
      ht: '60852.101',
      taxLabel: 'TVA 19 %',
    });
    expect(v.lines[1]).toMatchObject({ unitPrice: null, taxLabel: 'TVA 0 %' });
    expect(v.taxes).toEqual([
      { label: 'TVA 19 %', base: '60852.101', amount: '11561.899' },
      { label: 'TVA 0 %', base: '535.000', amount: '0.000' },
    ]);
  });

  it('U-132 several rates each get a TVA row; FODEC goes under other taxes', () => {
    const v = invoiceViewFromTeif(teif('v188-multirate.xml'));
    expect(v.taxes.map((t) => t.label)).toEqual(['TVA 19 %', 'TVA 13 %', 'TVA 7 %']);
    expect(v.totalTva).toBe('1955.500');
    expect(v.otherTaxes).toEqual([{ name: 'FODEC 1 %', base: '10000.000', amount: '100.000' }]);
    expect(v.totalTtc).toBe('12406.500');
  });

  it('U-133 the title follows the document type', () => {
    const inv = teif('v188-simple.xml');
    expect(invoiceViewFromTeif({ ...inv, documentType: 'I-12' }).title).toBe('Facture d’avoir');
    expect(invoiceViewFromTeif({ ...inv, documentType: 'I-13' }).title).toBe('Note d’honoraires');
    expect(invoiceViewFromTeif({ ...inv, documentType: 'I-99' }).title).toBe('Facture');
  });

  it('U-134 TTN reference, CEV and signature are carried over', () => {
    const v = invoiceViewFromTeif(teif('v188-simple.xml'));
    expect(v.ttnRef).toBe('0123456789012345678901234567');
    expect(v.cev).toMatch(/^iVBORw0KGgo/);
    expect(v.signed).toBe(true);
    const unsigned = invoiceViewFromTeif(teif('v188-minimal.xml'));
    expect(unsigned).toMatchObject({ ttnRef: null, cev: null, signed: false });
    expect(unsigned.seller.address).toBeNull();
  });
});
