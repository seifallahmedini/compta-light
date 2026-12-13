import { describe, expect, it } from 'vitest';
import { suggestFromText } from './suggest.js';

const OUR_MF = '1234567A/A/M/000';

describe('suggestFromText', () => {
  it('U-620 reads a total written with a dot for thousands and a comma for decimals', () => {
    const s = suggestFromText('Facture n° 12\nTotal TTC 1.234,500 DT', OUR_MF);
    expect(s.totalTtc).toMatchObject({ value: '1234.500', text: 'Total TTC 1.234,500 DT' });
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

describe('suggestFromText, owner-ai-assist', () => {
  it('U-711 reads the supplier name above its matricule fiscal', () => {
    const s = suggestFromText(
      'PAPETERIE DU LAC\nRue du Lac Léman, Tunis\nMF : 7654321C/A/M/000',
      OUR_MF,
    );
    expect(s.partnerName).toMatchObject({ value: 'Papeterie du Lac', text: 'PAPETERIE DU LAC' });
  });

  it('U-712 a document label is not a name', () => {
    const s = suggestFromText('FACTURE\nGarage Auto Lac SARL\nMF 1234567R/A/M/000', OUR_MF);
    expect(s.partnerName?.value).toBe('Garage Auto Lac SARL');
    expect(suggestFromText('Total TTC 12,500', OUR_MF).partnerName).toBeUndefined();
  });

  it('U-713 reads the invoice number', () => {
    for (const [text, value] of [
      ['FACTURE N° PL-2026-0412', 'PL-2026-0412'],
      ['Réf : 88120', '88120'],
      ['Ticket 004512   04/12/2026', '004512'],
      ['Note d’honoraires n° 2027/014', '2027/014'],
    ] as const) {
      expect(suggestFromText(text, OUR_MF).reference?.value, text).toBe(value);
    }
    expect(suggestFromText('FACTURE N° SANS', OUR_MF).reference).toBeUndefined();
  });

  it('U-714 finds the TVA rate from HT and TVA', () => {
    const rate = (tva: string) =>
      suggestFromText(`Total HT 100,000\nTotal TVA ${tva}`, OUR_MF).taxCode?.value;
    expect(rate('19,000')).toBe('TVA19');
    expect(rate('13,000')).toBe('TVA13');
    expect(rate('7,000')).toBe('TVA7');
    expect(rate('15,000')).toBeUndefined();
  });

  it('U-715 values read from text are sure and say so', () => {
    const s = suggestFromText('Date : 05/03/2026\nTotal TTC 12,500', OUR_MF);
    expect(s.date).toMatchObject({ confidence: 'high', source: 'text' });
    expect(s.totalTtc).toMatchObject({ confidence: 'high', source: 'text' });
  });
});
