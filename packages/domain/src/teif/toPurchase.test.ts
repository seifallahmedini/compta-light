import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Money } from '../money.js';
import { TAX_RATES } from '../tax.js';
import { buildQuickEntry, type BuiltEntry } from '../templates.js';
import { parseTeif } from './parse.js';
import { teifToPurchase, type TeifPurchaseContext } from './toPurchase.js';

const fixture = (name: string) =>
  parseTeif(
    readFileSync(
      fileURLToPath(new URL(`../../test/fixtures/teif/${name}`, import.meta.url)),
      'utf8',
    ),
  );
const id = (n: string) => `00000000-0000-4000-8000-${n.padStart(12, '0')}`;
const system = {
  SUPPLIERS: id('4011'),
  DEFAULT_EXPENSE: id('604'),
  TVA_DEDUCTIBLE: id('43666'),
  TVA_DEDUCTIBLE_FIXED_ASSETS: id('43662'),
  STAMP_DUTY_EXPENSE: id('6654'),
  RS_PAYABLE: id('432'),
  ROUNDING: id('657'),
};
const build = (input: Parameters<typeof buildQuickEntry>[0]) =>
  buildQuickEntry(input, { rates: TAX_RATES, system, accountCode: () => '6' });
const ctx = (over: Partial<TeifPurchaseContext> = {}): TeifPurchaseContext => ({
  companyMf: '7654321C/A/M/000',
  supplier: { id: id('900'), name: 'Garage Auto Lac', defaultAccountId: id('615'), rsCode: null },
  defaultExpenseAccountId: id('604'),
  ...over,
});
const balanced = (e: BuiltEntry) => {
  const sum = (k: 'debit' | 'credit') =>
    Money.sum(e.lines.map((l) => Money.fromString(l[k] ?? '0'))).toString();
  expect(sum('debit')).toBe(sum('credit'));
};

describe('TEIF to purchase', () => {
  it('U-024-01 the i20 invoice becomes a balanced purchase with its tax data', () => {
    const { input, review } = teifToPurchase(fixture('v188-simple.xml'), ctx());
    expect(input).toMatchObject({
      kind: 'purchase',
      date: '2027-01-15',
      reference: 'FA-2026-0417',
      partnerId: id('900'),
      stamp: '1.000',
      totalTtc: '72950.000',
      rsCode: null,
    });
    const e = build(input);
    expect(e.journalCode).toBe('AC');
    expect(e.totals).toMatchObject({ tva: '11561.899', ttc: '72950.000', rounding: '0.000' });
    expect(e.lines.find((l) => l.role === 'tax')).toMatchObject({
      taxCode: 'TVA19',
      taxBase: '60852.101',
    });
    expect(review).toEqual([]);
    balanced(e);
  });

  it('U-024-02 an invoice addressed to another company is refused', () => {
    expect(() =>
      teifToPurchase(fixture('v188-simple.xml'), ctx({ companyMf: '1111111AAM000' })),
    ).toThrowError(expect.objectContaining({ code: 'TEIF_WRONG_BUYER' }));
  });

  it('a company MF that cannot be read is flagged, not blocking', () => {
    expect(
      teifToPurchase(fixture('v188-simple.xml'), ctx({ companyMf: 'à compléter' })).review,
    ).toContain('COMPANY_MF_UNCHECKED');
  });

  it('U-024-03 lines go to the supplier’s usual expense account', () => {
    const { input } = teifToPurchase(fixture('v188-simple.xml'), ctx());
    expect(input.lines.map((l) => l.accountId)).toEqual([id('615'), id('615')]);
  });

  it('U-024-04 without one, the default expense account is used and flagged for review', () => {
    const { input, review } = teifToPurchase(
      fixture('v188-simple.xml'),
      ctx({ supplier: { id: id('900'), name: 'Garage', defaultAccountId: null, rsCode: null } }),
    );
    expect(input.lines.every((l) => l.accountId === id('604'))).toBe(true);
    expect(review).toEqual(['DEFAULT_ACCOUNT']);
  });

  it('U-024-05 the timbre fiscal becomes the stamp duty line', () => {
    const e = build(teifToPurchase(fixture('v188-simple.xml'), ctx()).input);
    expect(e.lines.find((l) => l.role === 'stamp')).toMatchObject({
      accountId: id('6654'),
      debit: '1.000',
    });
  });

  it('FODEC is a cost that bears the TVA rate whose base includes it', () => {
    const { input, review } = teifToPurchase(
      fixture('v188-multirate.xml'),
      ctx({ companyMf: '7654321CAM000' }),
    );
    expect(input.lines.at(-1)).toMatchObject({ label: 'FODEC', ht: '100.000', taxCode: 'TVA19' });
    expect(review).toContain('OTHER_TAX_AS_COST');
    const e = build(input);
    expect(e.totals).toMatchObject({ ttc: '12406.500', rounding: '0.000' });
    expect(e.totals.taxes.find((t) => t.code === 'TVA19')).toMatchObject({
      base: '10100.000',
      amount: '1919.000',
    });
    balanced(e);
  });

  it('the supplier’s usual withholding applies and is flagged', () => {
    const { input, review } = teifToPurchase(
      fixture('v187-comma.xml'),
      ctx({
        supplier: {
          id: id('901'),
          name: 'Équipements',
          defaultAccountId: null,
          rsCode: 'RS_ACH_1',
        },
      }),
    );
    expect(input.rsCode).toBe('RS_ACH_1');
    expect(review).toEqual(['DEFAULT_ACCOUNT', 'WITHHOLDING_FROM_SUPPLIER']);
    expect(build(input).totals).toMatchObject({ withholding: '11.900', net: '1179.100' });
  });

  it('credit notes are not imported yet, with a clear message', () => {
    const inv = { ...fixture('v188-simple.xml'), documentType: 'I-12' };
    expect(() => teifToPurchase(inv, ctx())).toThrowError(
      expect.objectContaining({
        code: 'TEIF_UNSUPPORTED_DOCUMENT',
        message: expect.stringContaining('avoir'),
      }),
    );
  });
});
