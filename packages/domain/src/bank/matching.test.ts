import { describe, expect, it } from 'vitest';
import { Money } from '../money.js';
import {
  assignmentLines,
  impliedRate,
  labelMentions,
  paymentLines,
  suggestMatches,
  toTnd,
  transferLines,
  type OpenItem,
} from './matching.js';

const item = (over: Partial<OpenItem>): OpenItem => ({
  lineId: 'l',
  entryId: 'e',
  entryNumber: 'VT-2027-0001',
  date: '2027-03-01',
  label: 'Facture',
  partnerId: 'p',
  partnerName: 'Atelier Ben Salah',
  kind: 'receivable',
  amount: '1154.300',
  ...over,
});
const roles = {
  CLIENTS: 'c411',
  SUPPLIERS: 's401',
  EXCHANGE_GAIN: 'g756',
  EXCHANGE_LOSS: 'l655',
  TVA_DEDUCTIBLE: 't43666',
  TVA_COLLECTED: 't436711',
  INTERNAL_TRANSFER: 'v58',
};
const balanced = (lines: { debit: string | null; credit: string | null }[]) => {
  const sum = (k: 'debit' | 'credit') =>
    Money.sum(lines.map((l) => Money.fromString(l[k] ?? '0'))).toString();
  expect(sum('debit')).toBe(sum('credit'));
};
const rows = (lines: { accountId: string; debit: string | null; credit: string | null }[]) =>
  lines.map((l) => [l.accountId, l.debit, l.credit]);

describe('suggestions', () => {
  const tndIn = {
    id: 'b',
    date: '2027-03-03',
    label: 'VIREMENT RECU ATELIER BEN SALAH',
    amount: '1154.300',
    currency: 'TND',
  };

  it('U-027-01 proposes the customer invoice with the same amount first, then by name', () => {
    const s = suggestMatches(tndIn, [
      item({ lineId: 'other', partnerName: 'Dar El Kitab', amount: '500.000' }),
      item({
        lineId: 'same',
        partnerName: 'Client comptoir',
        amount: '1154.300',
        date: '2027-02-20',
      }),
      item({ lineId: 'both' }),
    ]);
    expect(s.map((x) => [x.item.lineId, x.reasons])).toEqual([
      ['both', ['AMOUNT', 'NAME', 'DATE']],
      ['same', ['AMOUNT']],
    ]);
  });

  it('money out only looks at supplier invoices, and old or future invoices are left out', () => {
    const out = { ...tndIn, amount: '-84.500', label: 'PRLV STEG' };
    const s = suggestMatches(out, [
      item({ lineId: 'client', amount: '84.500' }),
      item({ lineId: 'steg', kind: 'payable', amount: '84.500', partnerName: 'STEG' }),
      item({ lineId: 'too-old', kind: 'payable', amount: '84.500', date: '2026-06-01' }),
      item({ lineId: 'later', kind: 'payable', amount: '84.500', date: '2027-03-20' }),
    ]);
    expect(s.map((x) => x.item.lineId)).toEqual(['steg']);
  });

  it('U-027-02 a USD receipt is compared at the given rate, within 3 %', () => {
    const usd = {
      id: 'b',
      date: '2027-03-20',
      label: 'VIREMENT ETRANGER RECU',
      amount: '4890.000',
      currency: 'USD',
    };
    const items = [
      item({ lineId: 'close', amount: '15000.000', partnerName: 'Acme Inc' }), // 4890 × 3.10 = 15159 (≈ 1 %)
      item({ lineId: 'far', amount: '9000.000', partnerName: 'Other' }),
    ];
    expect(suggestMatches(usd, items, '3.1').map((x) => [x.item.lineId, x.reasons[0]])).toEqual([
      ['close', 'AMOUNT_APPROX'],
    ]);
    // Without a rate, every recent customer invoice is listed, closest date first.
    expect(suggestMatches(usd, items).map((x) => x.item.lineId)).toHaveLength(2);
  });

  it('finds a partner name in a bank label, ignoring accents and legal forms', () => {
    expect(labelMentions('VIR SOCIETE DAR EL KITAB F118', 'Société Dar El Kitab SARL')).toBe(true);
    expect(labelMentions('VIR SOCIETE ATLAS', 'Société Dar El Kitab SARL')).toBe(false);
  });
});

describe('bank entries', () => {
  it('U-027-03 a dinar receipt settles the invoice exactly', () => {
    const { lines, exchange } = paymentLines({
      bankLedgerId: 'b5321',
      amount: '1154.300',
      currency: 'TND',
      tnd: '1154.300',
      items: [item({})],
      roles,
    });
    expect(rows(lines)).toEqual([
      ['b5321', '1154.300', null],
      ['c411', null, '1154.300'],
    ]);
    expect(lines[1]).toMatchObject({ partnerId: 'p', label: 'VT-2027-0001 Atelier Ben Salah' });
    expect(exchange).toBe('0.000');
  });

  it('refuses a dinar amount that differs from the invoices', () => {
    expect(() =>
      paymentLines({
        bankLedgerId: 'b',
        amount: '1000',
        currency: 'TND',
        tnd: '1000',
        items: [item({})],
        roles,
      }),
    ).toThrowError(expect.objectContaining({ code: 'AMOUNT_MISMATCH' }));
  });

  it('U-027-04 a USD receipt worth more dinars than invoiced books an exchange gain', () => {
    const tnd = toTnd('4890', '3.10'); // 15159.000
    const { lines, exchange } = paymentLines({
      bankLedgerId: 'b5324',
      amount: '4890.000',
      currency: 'USD',
      tnd,
      items: [item({ amount: '15000.000' })],
      roles,
    });
    expect(rows(lines)).toEqual([
      ['b5324', '15159.000', null],
      ['c411', null, '15000.000'],
      ['g756', null, '159.000'],
    ]);
    expect(exchange).toBe('159.000');
    balanced(lines);
  });

  it('a USD payment worth more dinars than the invoice books an exchange loss', () => {
    const { lines } = paymentLines({
      bankLedgerId: 'b5324',
      amount: '-1000.000',
      currency: 'USD',
      tnd: '3120.000',
      items: [item({ kind: 'payable', amount: '3100.000' })],
      roles,
    });
    expect(rows(lines)).toEqual([
      ['b5324', null, '3120.000'],
      ['s401', '3100.000', null],
      ['l655', '20.000', null],
    ]);
    balanced(lines);
  });

  it('review fix: an exchange difference above 5 % is refused (partial payment, wrong rate)', () => {
    // 10 000 TND invoice paid USD 1 000 at 3.1 = 3 100 TND: not an exchange result.
    expect(() =>
      paymentLines({
        bankLedgerId: 'b5324',
        amount: '1000.000',
        currency: 'USD',
        tnd: '3100.000',
        items: [item({ amount: '10000.000' })],
        roles,
      }),
    ).toThrowError(expect.objectContaining({ code: 'EXCHANGE_TOO_LARGE' }));
    // 5 % exactly is still booked.
    expect(
      paymentLines({
        bankLedgerId: 'b5324',
        amount: '1000.000',
        currency: 'USD',
        tnd: '3150.000',
        items: [item({ amount: '3000.000' })],
        roles,
      }).exchange,
    ).toBe('150.000');
    expect(() =>
      transferLines({
        from: { ledgerId: 'b5324', tnd: '5000.000' },
        to: { ledgerId: 'b5321', tnd: '200.000' },
        label: 'x',
        roles,
      }),
    ).toThrowError(expect.objectContaining({ code: 'EXCHANGE_TOO_LARGE' }));
  });

  it('U-027-05 bank fees with VAT split HT and TVA to the millime', () => {
    const lines = assignmentLines({
      bankLedgerId: 'b5321',
      amount: '-11.900',
      tnd: '11.900',
      accountId: 'f6278',
      label: 'COMMISSION',
      vat: { code: 'TVA19', rateBp: 1900 },
      roles,
    });
    expect(rows(lines)).toEqual([
      ['b5321', null, '11.900'],
      ['f6278', '10.000', null],
      ['t43666', '1.900', null],
    ]);
    expect(lines[2]).toMatchObject({ taxCode: 'TVA19', taxBase: '10.000' });
    // An amount that does not divide evenly still balances.
    balanced(
      assignmentLines({
        bankLedgerId: 'b',
        amount: '-7.777',
        tnd: '7.777',
        accountId: 'f',
        label: 'x',
        vat: { code: 'TVA19', rateBp: 1900 },
        roles,
      }),
    );
  });

  it('U-027-06 an FX sale: USD out, dinars in, the difference is an exchange result', () => {
    const lines = transferLines({
      from: { ledgerId: 'b5324', tnd: toTnd('16000', '3.08') }, // book value 49280
      to: { ledgerId: 'b5321', tnd: '49440.000' }, // dinars actually received
      label: 'Vente de devises',
      roles,
    });
    expect(rows(lines)).toEqual([
      ['b5321', '49440.000', null],
      ['b5324', null, '49280.000'],
      ['g756', null, '160.000'],
    ]);
    expect(impliedRate('16000', '49440')).toBe('3.090000');
  });

  it('converts foreign amounts to the millime', () => {
    expect(toTnd('4890.00', '3.0975')).toBe('15146.775');
    expect(toTnd('-0.01', '3.1')).toBe('0.031');
  });
});
