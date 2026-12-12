import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Money } from '../money.js';
import { TAX_RATES } from '../tax.js';
import { buildQuickEntry, type BuiltEntry } from '../templates.js';
import { parseTeif } from './parse.js';
import { teifDirection, teifToSale, type TeifSaleContext } from './toSale.js';

const xml = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../test/fixtures/teif/${name}`, import.meta.url)), 'utf8');
const fixture = (name: string) => parseTeif(xml(name));
const id = (n: string) => `00000000-0000-4000-8000-${n.padStart(12, '0')}`;
const system = {
  CLIENTS: id('4111'),
  DEFAULT_REVENUE: id('706'),
  TVA_COLLECTED: id('43671'),
  STAMP_DUTY_COLLECTED: id('4371'),
  RS_RECEIVABLE: id('4341'),
  ROUNDING: id('657'),
};
const build = (input: Parameters<typeof buildQuickEntry>[0]) =>
  buildQuickEntry(input, { rates: TAX_RATES, system, accountCode: () => '7' });

/** In v187-comma.xml the seller is 0987654BAP000: here that is us. */
const SELLER_MF = '0987654B/A/P/000';
const ctx = (over: Partial<TeifSaleContext> = {}): TeifSaleContext => ({
  companyMf: SELLER_MF,
  client: { id: id('950'), name: 'Client SA', defaultAccountId: null, rsCode: null },
  defaultRevenueAccountId: id('706'),
  ...over,
});
const balanced = (e: BuiltEntry) => {
  const sum = (k: 'debit' | 'credit') =>
    Money.sum(e.lines.map((l) => Money.fromString(l[k] ?? '0'))).toString();
  expect(sum('debit')).toBe(sum('credit'));
};

describe('TEIF to sale', () => {
  it('U-630 an invoice we issued becomes a balanced sale', () => {
    const inv = fixture('v187-comma.xml');
    expect(teifDirection(inv, SELLER_MF)).toBe('sale');
    expect(teifDirection(inv, '7654321C/A/M/000')).toBe('purchase');
    const { input, review } = teifToSale(inv, ctx());
    expect(input).toMatchObject({
      kind: 'sale',
      date: inv.date,
      reference: inv.number,
      partnerId: id('950'),
      partnerName: 'Client SA',
      stamp: '1.000',
      totalTtc: '1191.000',
      rsCode: null,
    });
    expect(input.lines.every((l) => l.accountId === id('706'))).toBe(true);
    expect(review).toEqual(['DEFAULT_ACCOUNT']);
    const e = build(input);
    expect(e.journalCode).toBe('VT');
    expect(e.totals.ttc).toBe('1191.000');
    balanced(e);
  });

  it('U-631 a client who withholds tax gives an RS receivable line', () => {
    const { input, review } = teifToSale(
      fixture('v187-comma.xml'),
      ctx({
        client: {
          id: id('950'),
          name: 'Client SA',
          defaultAccountId: id('705'),
          rsCode: 'RS_HON_3',
        },
      }),
    );
    expect(input.rsCode).toBe('RS_HON_3');
    expect(review).toEqual(['WITHHOLDING_BY_CLIENT']);
    const e = build(input);
    expect(e.lines.some((l) => l.accountId === id('4341') && l.debit)).toBe(true);
    balanced(e);
  });

  it('U-632 an invoice between two other companies is refused', () => {
    const inv = fixture('v187-comma.xml');
    expect(teifDirection(inv, '1111111A/A/M/000')).toBeNull();
    expect(() => teifToSale(inv, ctx({ companyMf: '1111111A/A/M/000' }))).toThrowError(
      expect.objectContaining({ code: 'TEIF_NOT_OURS' }),
    );
  });

  it('U-633 a credit note we issued is still entered by hand', () => {
    const inv = parseTeif(xml('v187-comma.xml').replace('code="I-11"', 'code="I-12"'));
    expect(() => teifToSale(inv, ctx())).toThrowError(
      expect.objectContaining({ code: 'TEIF_UNSUPPORTED_DOCUMENT' }),
    );
  });

  it('U-634 totals that do not agree are refused when reading the file', () => {
    const tampered = xml('v187-comma.xml').replace('1191', '1291');
    expect(() => parseTeif(tampered)).toThrowError(
      expect.objectContaining({ code: 'TEIF_TOTALS_MISMATCH' }),
    );
  });

  it('a sale with other taxes than TVA is entered by hand', () => {
    const inv = fixture('v188-multirate.xml');
    expect(() => teifToSale(inv, ctx())).toThrowError(
      expect.objectContaining({ code: 'TEIF_UNSUPPORTED_DOCUMENT' }),
    );
  });
});
