import { describe, expect, it } from 'vitest';
import { checkReading, mergeSuggestions, type AiReading } from '../ai/reading.js';
import { buildProposal } from '../owner/proposal.js';
import { parsePrintedAmount, suggestFromText } from './suggest.js';

/** Our company, and a made-up English invoice it issued to a foreign client, in dollars. */
const OUR_MF = '7777777B/A/M/000';
const OWN_INVOICE = `ACME CONSULTING Invoice #2026-11
12 RUE DE MARSEILLE, TUNIS
contact@acme-consulting.tn
+21670000000
Tax Id : 7777777B/A/M/000
BILL TO
Globex Corporation Invoice Date: November 30, 2026
100 Main St
Springfield
United States
Due Date: December 15, 2026
DESCRIPTION QTY UNIT PRICE TOTAL
Consulting services 21 220 4620.00
Equipment Fees 1 50 50.00
SUBTOTAL 4670.00
TAX RATE 0.00%
TOTAL TAX 0.00
STAMP 0
Balance Due 4,670.000 USD`;

const f = (value: string | null, confidence: 'high' | 'medium' | 'low' = 'high') => ({
  value,
  confidence,
  sourceText: value ?? '',
});

const ownReading: AiReading = {
  documentType: 'invoice',
  supplierNamePrinted: f('ACME CONSULTING'),
  supplierNameLatin: f('ACME CONSULTING'),
  supplierMf: f('7777777B/A/M/000'),
  clientName: f('Globex Corporation'),
  clientMf: f(null, 'low'),
  date: f('2026-11-30'),
  number: f('#2026-11'),
  currency: f('USD'),
  rates: [{ ratePercent: '0.00', base: '4670.00', tva: '0.00' }],
  totalHt: f('4670.00'),
  totalTva: f('0.00'),
  stamp: f('0'),
  totalTtc: f('4,670.000'),
};

const accounts = ['604', '705', '706'].map((code) => ({
  id: `a${code}`,
  code,
  archivedAt: null as string | null,
}));
const ctx = { accounts, system: { DEFAULT_EXPENSE: 'a604', DEFAULT_REVENUE: 'a705' } };

describe('foreign-currency and own (sale) invoices', () => {
  it('U-740 amounts in the English format are read', () => {
    for (const [printed, value] of [
      ['4,670.000', '4670.000'],
      ['4,670.00', '4670.000'],
      ['1,234,567.5', '1234567.500'],
      ['1,234,567', '1234567.000'],
      // Tunisian formats are unchanged.
      ['12,500', '12.500'],
      ['1.234,500', '1234.500'],
      ['4670.00', '4670.000'],
    ] as const) {
      expect(parsePrintedAmount(printed)?.toString(), printed).toBe(value);
    }
  });

  it('U-741 an invoice we issued reads as a sale to the client, in USD', () => {
    const s = suggestFromText(OWN_INVOICE, OUR_MF);
    expect(s.direction?.value).toBe('sale');
    expect(s.partnerName?.value).toBe('Globex Corporation');
    expect(s.partnerMf).toBeUndefined();
    expect(s.totalTtc?.value).toBe('4670.000');
    expect(s.totalHt?.value).toBe('4670.000');
    expect(s.tva?.value).toBe('0.000');
    expect(s.taxCode?.value).toBe('TVA0');
    expect(s.currency?.value).toBe('USD');
    expect(s.notes).toContain('FOREIGN_CURRENCY');
    expect(s.reference?.value).toBe('2026-11');
  });

  it('U-742 an e-mail address, a phone or a "Bill to" label is never a name', () => {
    const s = suggestFromText(
      'contact@papeterie.tn\n+216 71 000 000\nBILL TO\nPapeterie du Lac\nFacture n° 12\nTotal TTC 12,500',
      '',
    );
    expect(s.partnerName?.value).toBe('Papeterie du Lac');
    expect(s.direction).toBeUndefined();
    expect(s.currency).toBeUndefined();
  });

  it('U-743 an AI reading of our own invoice turns the client into the partner', () => {
    const r = checkReading(ownReading, '2026-12-13', OUR_MF);
    expect(r.failed).toBe(false);
    expect(r.suggestions.direction?.value).toBe('sale');
    expect(r.suggestions.partnerName?.value).toBe('Globex Corporation');
    expect(r.suggestions.partnerMf).toBeUndefined();
    expect(r.suggestions.totalTtc?.value).toBe('4670.000');
    expect(r.suggestions.taxCode?.value).toBe('TVA0');
    expect(r.suggestions.currency?.value).toBe('USD');
    expect(r.suggestions.notes).toContain('FOREIGN_CURRENCY');
    // A supplier's invoice to us stays a purchase, in dinars.
    const theirs = checkReading(
      { ...ownReading, supplierMf: f('7654321C/A/M/000'), currency: f('TND') },
      '2026-12-13',
      OUR_MF,
    );
    expect(theirs.suggestions.direction?.value).toBe('purchase');
    expect(theirs.suggestions.partnerName?.value).toBe('ACME CONSULTING');
    expect(theirs.suggestions.currency).toBeUndefined();
  });

  it('U-744 the AI name wins over the text-layer guess; text amounts still win', () => {
    const text = suggestFromText('PAPETERIE DU LAC\nTotal TTC 12,500', '');
    const ai = checkReading(
      {
        ...ownReading,
        supplierMf: f(null, 'low'),
        supplierNameLatin: f('Papeterie du Lac Berges'),
        currency: f(null, 'low'),
        totalTtc: f('12,000'),
        totalHt: f(null),
        totalTva: f(null),
        rates: [],
      },
      '2026-12-13',
      OUR_MF,
    ).suggestions;
    const merged = mergeSuggestions(text, ai);
    expect(merged.partnerName?.value).toBe('Papeterie du Lac Berges');
    expect(merged.totalTtc?.value).toBe('12.500');
  });

  it('U-745 a sale in a foreign currency is proposed as a sale, without a dinar total', () => {
    const s = suggestFromText(OWN_INVOICE, OUR_MF);
    const p = buildProposal({ ...ctx, suggestions: s, partner: null });
    expect(p.kind).toBe('sale');
    expect(p.accountId?.value).toBe('a705');
    expect(p.totalTtc).toBeNull();
    expect(p.currency).toBe('USD');
    expect(p.ready).toBe(false);
    // In dinars, the same sale is ready.
    const tnd = buildProposal({
      ...ctx,
      suggestions: { ...s, currency: undefined, notes: [] },
      partner: null,
    });
    expect(tnd).toMatchObject({ kind: 'sale', currency: null, ready: true });
    expect(tnd.totalTtc?.value).toBe('4670.000');
  });
});
