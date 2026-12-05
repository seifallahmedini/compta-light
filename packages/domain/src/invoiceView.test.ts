import { describe, expect, it } from 'vitest';
import { invoiceViewFromQuick, type InvoiceParties } from './invoiceView.js';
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
