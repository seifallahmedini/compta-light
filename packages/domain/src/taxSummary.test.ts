import { describe, expect, it } from 'vitest';
import { reverseLines } from './entries.js';
import type { SystemAccountRole } from './systemAccounts.js';
import { TAX_RATES } from './tax.js';
import { buildTaxSummary, monthRange, type TaxSummaryLine } from './taxSummary.js';
import { buildQuickEntry, type QuickEntryInput } from './templates.js';

/** System accounts: the id is the role, the code is the NC 01 default. */
const CODES: Partial<Record<SystemAccountRole, string>> = {
  CLIENTS: '411',
  SUPPLIERS: '401',
  TVA_COLLECTED: '4367',
  TVA_DEDUCTIBLE: '4366',
  TVA_DEDUCTIBLE_FIXED_ASSETS: '4362',
  RS_PAYABLE: '4353',
  RS_RECEIVABLE: '4354',
  STAMP_DUTY_COLLECTED: '4368',
  STAMP_DUTY_EXPENSE: '6371',
  ROUNDING: '658',
  TVA_PAYABLE: '4369',
};
const system = Object.fromEntries(Object.keys(CODES).map((r) => [r, r]));
const ctx = {
  rates: TAX_RATES,
  system,
  accountCode: (id: string) => CODES[id as SystemAccountRole] ?? id,
};

let n = 0;
/** The posted lines of a quick entry, as the API reads them. */
function invoice(
  kind: 'sale' | 'purchase',
  lines: { account: string; ht: string; tax: string }[],
  extra: Partial<QuickEntryInput> & { partner?: [string, string, string] } = {},
): TaxSummaryLine[] {
  const entryId = `e${++n}`;
  const [partnerId, partnerName, partnerMf] = extra.partner ?? [null, null, null];
  const built = buildQuickEntry(
    {
      kind,
      date: '2027-03-10',
      reference: `F${n}`,
      partnerId: partnerId ? '00000000-0000-4000-8000-00000000000' + n : null,
      partnerName,
      lines: lines.map((l) => ({ accountId: l.account, ht: l.ht, taxCode: l.tax })),
      stamp: kind === 'sale' ? '1.000' : null,
      ...extra,
    },
    ctx,
  );
  return built.lines.map((l) => ({
    entryId,
    journalType: kind === 'sale' ? 'sales' : 'purchases',
    accountCode: ctx.accountCode(l.accountId),
    role: l.accountId in CODES ? (l.accountId as SystemAccountRole) : null,
    debit: l.debit ?? '0',
    credit: l.credit ?? '0',
    taxCode: l.taxCode,
    taxBase: l.taxBase,
    partnerId: l.partnerId ? partnerId : null,
    partnerName: l.partnerId ? partnerName : null,
    partnerMf: l.partnerId ? partnerMf : null,
  }));
}

const summary = (lines: TaxSummaryLine[], previousCredit = '0') =>
  buildTaxSummary({ month: '2027-03', lines, rates: TAX_RATES, previousCredit });

describe('buildTaxSummary', () => {
  it('U-028-01 sums collected and deductible TVA per rate', () => {
    const s = summary([
      ...invoice('sale', [{ account: '705', ht: '1000', tax: 'TVA19' }]),
      ...invoice('sale', [
        { account: '705', ht: '500', tax: 'TVA19' },
        { account: '706', ht: '200', tax: 'TVA7' },
      ]),
      ...invoice('purchase', [{ account: '604', ht: '300', tax: 'TVA19' }]),
      ...invoice('purchase', [{ account: '606', ht: '100', tax: 'TVA7' }]),
      ...invoice('purchase', [{ account: '2283', ht: '2000', tax: 'TVA19' }]),
    ]);
    expect(s.tva.collected).toEqual([
      { code: 'TVA19', label: expect.any(String), rateBp: 1900, base: '1500.000', tax: '285.000' },
      { code: 'TVA7', label: expect.any(String), rateBp: 700, base: '200.000', tax: '14.000' },
    ]);
    expect(s.tva.deductible.map((r) => [r.code, r.base, r.tax])).toEqual([
      ['TVA19', '300.000', '57.000'],
      ['TVA7', '100.000', '7.000'],
    ]);
    expect(s.tva.deductibleFixedAssets.map((r) => [r.code, r.base, r.tax])).toEqual([
      ['TVA19', '2000.000', '380.000'],
    ]);
    expect(s.tva.collectedTotal).toBe('299.000');
    expect(s.tva.deductibleTotal).toBe('444.000');
    expect(s.stampDuty).toBe('2.000');
    expect(s.warnings).toEqual([]);
  });

  it('U-028-02 net TVA due', () => {
    const s = summary([
      ...invoice('sale', [{ account: '705', ht: '2000', tax: 'TVA19' }]), // 380
      ...invoice('purchase', [{ account: '604', ht: '500', tax: 'TVA19' }]), // 95
    ]);
    expect(s.tva).toMatchObject({ net: '285.000', due: '285.000', newCredit: '0.000' });
  });

  it('U-028-03 more deductible than collected gives a credit to carry forward', () => {
    const s = summary([
      ...invoice('sale', [{ account: '705', ht: '263.158', tax: 'TVA19' }]), // 50
      ...invoice('purchase', [{ account: '604', ht: '1052.632', tax: 'TVA19' }]), // 200
    ]);
    expect(s.tva).toMatchObject({ net: '-150.000', due: '0.000', newCredit: '150.000' });
  });

  it('U-028-04 uses the previous credit first', () => {
    const lines = [
      ...invoice('sale', [{ account: '705', ht: '1000', tax: 'TVA19' }]), // 190
      ...invoice('purchase', [{ account: '604', ht: '473.684', tax: 'TVA19' }]), // 90
    ];
    expect(summary(lines, '150').tva).toMatchObject({
      previousCredit: '150.000',
      net: '-50.000',
      due: '0.000',
      newCredit: '50.000',
    });
    expect(summary(lines, '60').tva).toMatchObject({ due: '40.000', newCredit: '0.000' });
  });

  it('U-028-05 an entry and its reversal cancel out', () => {
    const sale = invoice('sale', [{ account: '705', ht: '1000', tax: 'TVA19' }], {
      rsCode: 'RS_HON_3',
      partner: ['p', 'Client', '1234567R/A/M/000'],
    });
    const reversal = reverseLines(sale).map((l) => ({ ...l, entryId: 'rev' }));
    const s = summary([...sale, ...reversal]);
    expect(s.tva.collected).toEqual([]);
    expect(s.withholding.suffered).toEqual([]);
    expect(s.stampDuty).toBe('0.000');
    expect(s.tva.due).toBe('0.000');
    // A reversal alone (the invoice was declared last month) lowers this month.
    const later = summary(reversal);
    expect(later.tva.collected.map((r) => [r.base, r.tax])).toEqual([['-1000.000', '-190.000']]);
    expect(later.tva.newCredit).toBe('190.000');
  });

  it('U-028-06 lists withholding per rate and per partner', () => {
    const s = summary([
      ...invoice('purchase', [{ account: '622', ht: '1000', tax: 'TVA19' }], {
        rsCode: 'RS_HON_3',
        partner: ['a', 'Cabinet Amri', '1111111A/A/P/000'],
      }),
      ...invoice('purchase', [{ account: '622', ht: '2000', tax: 'TVA19' }], {
        rsCode: 'RS_HON_3',
        partner: ['b', 'Bureau Ben Ali', '2222222B/A/P/000'],
      }),
      ...invoice('purchase', [{ account: '613', ht: '500', tax: 'TVA19' }], {
        rsCode: 'RS_LOY_10',
        partner: ['a', 'Cabinet Amri', '1111111A/A/P/000'],
      }),
      ...invoice('sale', [{ account: '706', ht: '1000', tax: 'TVA19' }], {
        rsCode: 'RS_HON_3',
        partner: ['c', 'Client SA', '3333333C/A/M/000'],
      }),
    ]);
    const w = s.withholding;
    expect(w.withheld.map((r) => [r.code, r.base, r.amount])).toEqual([
      ['RS_LOY_10', '595.000', '59.500'],
      ['RS_HON_3', '3570.000', '107.100'],
    ]);
    expect(w.withheld[1]!.partners.map((p) => [p.name, p.mf, p.base, p.amount])).toEqual([
      ['Bureau Ben Ali', '2222222B/A/P/000', '2380.000', '71.400'],
      ['Cabinet Amri', '1111111A/A/P/000', '1190.000', '35.700'],
    ]);
    expect(w.withheldTotal).toBe('166.600');
    expect(w.suffered.map((r) => [r.code, r.amount, r.partners.length])).toEqual([
      ['RS_HON_3', '35.700', 1],
    ]);
    expect(w.sufferedTotal).toBe('35.700');
  });

  it('counts exempt and zero-rated sales with their base and no tax', () => {
    const s = summary(invoice('sale', [{ account: '705', ht: '15000', tax: 'EXO' }]));
    expect(s.tva.collected.map((r) => [r.code, r.base, r.tax])).toEqual([
      ['EXO', '15000.000', '0.000'],
    ]);
    expect(s.tva.due).toBe('0.000');
  });

  it('ignores TVA settlements and flags TVA without a tax code on invoices', () => {
    const settlement: TaxSummaryLine[] = [
      { role: 'TVA_COLLECTED', accountCode: '4367', debit: '190', credit: '0' },
      { role: 'TVA_PAYABLE', accountCode: '4369', debit: '0', credit: '190' },
    ].map((l) => ({
      ...l,
      role: l.role as SystemAccountRole,
      entryId: 'od',
      journalType: 'general',
      taxCode: null,
      taxBase: null,
      partnerId: null,
      partnerName: null,
      partnerMf: null,
    }));
    const manual: TaxSummaryLine = {
      ...settlement[0]!,
      entryId: 'm',
      journalType: 'purchases',
      credit: '0',
      debit: '19',
    };
    manual.role = 'TVA_DEDUCTIBLE';
    const s = summary([
      ...invoice('sale', [{ account: '705', ht: '1000', tax: 'TVA19' }]),
      ...settlement,
      manual,
    ]);
    expect(s.tva.collectedTotal).toBe('190.000');
    expect(s.warnings).toEqual([{ code: 'UNTAGGED_TVA', lines: 1, amount: '19.000' }]);
  });

  it('flags a tax that does not match its base beyond rounding', () => {
    const lines = invoice('sale', [{ account: '705', ht: '1000', tax: 'TVA19' }]).map((l) =>
      l.role === 'TVA_COLLECTED' ? { ...l, credit: '180' } : l,
    );
    expect(summary(lines).warnings).toEqual([
      {
        code: 'TAX_MISMATCH',
        section: 'collected',
        taxCode: 'TVA19',
        expected: '190.000',
        actual: '180.000',
      },
    ]);
  });

  it('monthRange gives the first and last day', () => {
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(() => monthRange('2027-13')).toThrow();
  });
});
