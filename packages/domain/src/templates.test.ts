import { describe, expect, it } from 'vitest';
import { Money } from './money.js';
import { TAX_RATES } from './tax.js';
import {
  buildQuickEntry,
  QuickEntryError,
  type BuiltEntry,
  type QuickEntryInput,
} from './templates.js';

// Account ids are uuids in real use; readable names keep the tests legible.
const id = (name: string) => `00000000-0000-4000-8000-${name.padStart(12, '0')}`;
const codes: Record<string, string> = {
  [id('4111')]: '4111',
  [id('4011')]: '4011',
  [id('705')]: '705',
  [id('604')]: '604',
  [id('606')]: '606',
  [id('2282')]: '2282',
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

const base = (over: Partial<QuickEntryInput>): QuickEntryInput => ({
  kind: 'sale',
  date: '2027-01-15',
  reference: 'F-001',
  partnerId: null,
  partnerName: 'Dar El Kitab',
  lines: [{ accountId: id('705'), ht: '1000', taxCode: 'TVA19' }],
  stamp: null,
  rsCode: null,
  totalTtc: null,
  ...over,
});

/** [account, debit, credit, taxCode, taxBase] for compact assertions. */
const rows = (e: BuiltEntry) =>
  e.lines.map((l) => [
    l.accountId.slice(-6).replace(/^0+/, ''),
    l.debit,
    l.credit,
    l.taxCode,
    l.taxBase,
  ]);

function balanced(e: BuiltEntry) {
  const sum = (k: 'debit' | 'credit') =>
    Money.sum(e.lines.map((l) => Money.fromString(l[k] ?? '0')));
  expect(sum('debit').toString()).toBe(sum('credit').toString());
}

describe('quick entry', () => {
  it('U-022-01 simple sale with timbre', () => {
    const e = buildQuickEntry(base({ stamp: '1' }), ctx);
    expect(e.journalCode).toBe('VT');
    expect(e.label).toBe('Facture F-001 Dar El Kitab');
    expect(rows(e)).toEqual([
      ['4111', '1191.000', null, null, null],
      ['705', null, '1000.000', 'TVA19', '1000.000'],
      ['436711', null, '190.000', 'TVA19', '1000.000'],
      ['437', null, '1.000', null, null],
    ]);
    balanced(e);
  });

  it('U-022-02 simple purchase', () => {
    const e = buildQuickEntry(
      base({ kind: 'purchase', lines: [{ accountId: id('606'), ht: '500', taxCode: 'TVA19' }] }),
      ctx,
    );
    expect(e.journalCode).toBe('AC');
    expect(rows(e)).toEqual([
      ['4011', null, '595.000', null, null],
      ['606', '500.000', null, 'TVA19', '500.000'],
      ['43666', '95.000', null, 'TVA19', '500.000'],
    ]);
    balanced(e);
  });

  it('U-022-03 golden case: the i20 invoice (19 % + 0 % débours + timbre)', () => {
    const e = buildQuickEntry(
      base({
        kind: 'purchase',
        reference: 'FA-2026-0417',
        partnerName: 'Garage agréé',
        lines: [
          { accountId: id('604'), ht: '60852.101', taxCode: 'TVA19' },
          { accountId: id('604'), ht: '535.000', taxCode: 'TVA0', label: 'Débours' },
        ],
        stamp: '1',
        totalTtc: '72950.000',
      }),
      ctx,
    );
    expect(e.totals).toMatchObject({
      ht: '61387.101',
      tva: '11561.899',
      ttc: '72950.000',
      rounding: '0.000',
    });
    expect(rows(e)[0]).toEqual(['4011', null, '72950.000', null, null]);
    expect(e.lines.filter((l) => l.role === 'tax')).toHaveLength(1);
    expect(e.lines.find((l) => l.taxCode === 'TVA0')).toMatchObject({
      debit: '535.000',
      taxBase: '535.000',
    });
    balanced(e);
  });

  it('U-022-04 two rates give two TVA lines with their codes and bases', () => {
    const e = buildQuickEntry(
      base({
        lines: [
          { accountId: id('705'), ht: '100', taxCode: 'TVA19' },
          { accountId: id('705'), ht: '100', taxCode: 'TVA7' },
        ],
      }),
      ctx,
    );
    expect(
      e.lines.filter((l) => l.role === 'tax').map((l) => [l.taxCode, l.taxBase, l.credit]),
    ).toEqual([
      ['TVA19', '100.000', '19.000'],
      ['TVA7', '100.000', '7.000'],
    ]);
    balanced(e);
  });

  it('U-022-05 RS on a purchase: withheld on the TTC, the supplier is owed the rest', () => {
    const e = buildQuickEntry(
      base({
        kind: 'purchase',
        lines: [{ accountId: id('606'), ht: '1000', taxCode: 'TVA19' }],
        rsCode: 'RS_ACH_15',
        stamp: '1',
      }),
      ctx,
    );
    // TTC 1191 incl. timbre; RS 1.5 % of 1190 = 17.850; supplier gets 1173.150.
    expect(e.totals).toMatchObject({ ttc: '1191.000', withholding: '17.850', net: '1173.150' });
    expect(rows(e)[0]).toEqual(['4011', null, '1173.150', null, null]);
    expect(rows(e).at(-1)).toEqual(['432', null, '17.850', 'RS_ACH_15', '1190.000']);
    balanced(e);
  });

  it('RS on a sale goes to the receivable the customer withheld', () => {
    const e = buildQuickEntry(base({ rsCode: 'RS_HON_3' }), ctx);
    expect(rows(e)[0]).toEqual(['4111', '1154.300', null, null, null]);
    expect(rows(e).at(-1)).toEqual(['4341', '35.700', null, 'RS_HON_3', '1190.000']);
    balanced(e);
  });

  it('U-022-06 a printed TTC a millime off goes to the rounding account', () => {
    const e = buildQuickEntry(
      base({
        kind: 'purchase',
        lines: [{ accountId: id('606'), ht: '10.005', taxCode: 'TVA19' }],
        totalTtc: '11.907', // computed: 10.005 + 1.901 = 11.906
      }),
      ctx,
    );
    expect(e.totals.rounding).toBe('0.001');
    expect(e.lines.find((l) => l.role === 'rounding')).toMatchObject({
      debit: '0.001',
      credit: null,
    });
    expect(rows(e)[0]).toEqual(['4011', null, '11.907', null, null]);
    balanced(e);
  });

  it('U-022-07 a larger gap is refused', () => {
    expect(() => buildQuickEntry(base({ totalTtc: '1190.010' }), ctx)).toThrowError(
      expect.objectContaining({ code: 'ROUNDING_TOO_LARGE' }),
    );
  });

  it('a fixed-asset purchase recovers TVA on the fixed-asset account', () => {
    const e = buildQuickEntry(
      base({
        kind: 'purchase',
        lines: [
          { accountId: id('2282'), ht: '2000', taxCode: 'TVA19' },
          { accountId: id('606'), ht: '100', taxCode: 'TVA19' },
        ],
      }),
      ctx,
    );
    expect(
      e.lines
        .filter((l) => l.role === 'tax')
        .map((l) => [l.accountId.slice(-5), l.debit, l.taxBase]),
    ).toEqual([
      ['43662', '380.000', '2000.000'],
      ['43666', '19.000', '100.000'],
    ]);
    balanced(e);
  });

  it('refuses zero lines, unknown rates and a missing application account', () => {
    const err = (fn: () => unknown) => {
      try {
        fn();
      } catch (e) {
        return (e as QuickEntryError).code;
      }
      return null;
    };
    expect(
      err(() =>
        buildQuickEntry(
          base({ lines: [{ accountId: id('705'), ht: '0', taxCode: 'TVA19' }] }),
          ctx,
        ),
      ),
    ).toBe('LINE_AMOUNT');
    expect(
      err(() =>
        buildQuickEntry(
          base({ lines: [{ accountId: id('705'), ht: '1', taxCode: 'TVA21' }] }),
          ctx,
        ),
      ),
    ).toBe('RATE_NOT_FOUND');
    expect(
      err(() =>
        buildQuickEntry(
          base({ lines: [{ accountId: id('705'), ht: '1', taxCode: 'RS_HON_3' }] }),
          ctx,
        ),
      ),
    ).toBe('RATE_NOT_FOUND');
    expect(err(() => buildQuickEntry(base({ rsCode: 'TVA19' }), ctx))).toBe('RS_NOT_A_WITHHOLDING');
    expect(err(() => buildQuickEntry(base({}), { ...ctx, system: {} }))).toBe(
      'MISSING_SYSTEM_ACCOUNT',
    );
  });
});
