import { describe, expect, it } from 'vitest';
import { suggestFromText } from './suggest.js';

const OUR_MF = '1234567A/A/M/000';

describe('suggestFromText', () => {
  it('U-620 reads a total written with a dot for thousands and a comma for decimals', () => {
    const s = suggestFromText('Facture n° 12\nTotal TTC 1.234,500 DT', OUR_MF);
    expect(s.totalTtc).toEqual({ value: '1234.500', text: 'Total TTC 1.234,500 DT' });
  });

  it('U-621 reads the other usual ways of writing amounts', () => {
    for (const [text, value] of [
      ['Net à payer : 1 234,500', '1234.500'],
      ['Total TTC 1234.500', '1234.500'],
      ['Montant TTC 1234,5', '1234.500'],
      ['TOTAL TTC 59,500', '59.500'],
    ] as const) {
      expect(suggestFromText(text, OUR_MF).totalTtc?.value, text).toBe(value);
    }
  });

  it('U-622 reads the invoice date and ignores impossible dates', () => {
    expect(suggestFromText('Date : 05/03/2026', OUR_MF).date?.value).toBe('2026-03-05');
    expect(suggestFromText('Tunis le 31-01-2027', OUR_MF).date?.value).toBe('2027-01-31');
    expect(suggestFromText('Échéance 31/02/2026', OUR_MF).date).toBeUndefined();
  });

  it('U-623 keeps the other party’s matricule fiscal, never ours', () => {
    const text = 'Client MF : 1234567/A/A/M/000\nFournisseur MF : 7654321C/A/M/000';
    expect(suggestFromText(text, OUR_MF).partnerMf?.value).toBe('7654321CAM000');
    expect(suggestFromText('MF 1234567AAM000', OUR_MF).partnerMf).toBeUndefined();
  });

  it('U-624 checks that the totals agree, stamp duty included', () => {
    const lines = (ttc: string) => `Total HT 1.000,000\nTotal TVA 190,000\nTotal TTC ${ttc}`;
    const withStamp = suggestFromText(lines('1.191,000'), OUR_MF);
    expect(withStamp.totalHt?.value).toBe('1000.000');
    expect(withStamp.tva?.value).toBe('190.000');
    expect(withStamp.notes).toEqual(['TOTALS_WITH_STAMP']);
    expect(suggestFromText(lines('1.190,000'), OUR_MF).notes).toBeUndefined();
    expect(suggestFromText(lines('1.500,000'), OUR_MF).notes).toEqual(['TOTALS_MISMATCH']);
  });

  it('U-625 finds nothing in an unrelated text, without throwing', () => {
    expect(suggestFromText('', OUR_MF)).toEqual({});
    expect(suggestFromText('Bonne année à tous nos clients', OUR_MF)).toEqual({});
  });
});
