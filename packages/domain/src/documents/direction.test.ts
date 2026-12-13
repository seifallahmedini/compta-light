import { describe, expect, it } from 'vitest';
import { checkReading, mergeSuggestions, type AiReading } from '../ai/reading.js';
import { suggestFromText } from './suggest.js';

/** Our company. The invoices below are made up, laid out like real ones sent to it. */
const OUR_MF = '1234567A/A/M/000';

/** A supplier's invoice whose "CLIENT" label ends a line, our matricule in the client block. */
const CLIENT_AT_LINE_END = `FACTURE
N° FAC-000004
Date 30-04-2026 CLIENT
NOTRE SOCIETE
12 AVENUE DE LA LIBERTE
1002 TUNIS Tunisie
M/F 1234567AAM000
Email : compta@notre-societe.tn
# Référence Description Quantité PU HT TVA Total HT
1 P-00001 Assistance comptable 7 170,000 DT 19 % 1 190,000 DT
TOTAL HT 1 190,000 DT
TOTAL TTC 1 417,100 DT`;

/** A booking site's invoice: our company named at the top, with no client label at all. */
const NO_CLIENT_LABEL = `06/05/2026 15:35 reservations.example.tn/facture
STE : notre societe 1234567 A / A/M/000
- Tunisie
Facture N°2026024748
Date de facturation : 06/05/2026
Facturé(e) par : Voyages Exemple
Hôtel : Hôtel de la Plage, Hammamet
Total TTC 832,540`;

const f = (value: string | null, confidence: 'high' | 'medium' | 'low' = 'high') => ({
  value,
  confidence,
  sourceText: value ?? '',
});

/** The model's reading of a supplier's invoice to us. */
const supplierReading = (supplierMf: string | null): AiReading => ({
  documentType: 'invoice',
  supplierNamePrinted: f('Voyages Exemple'),
  supplierNameLatin: f('Voyages Exemple'),
  supplierMf: f(supplierMf, supplierMf ? 'high' : 'low'),
  clientName: f('Notre Société'),
  clientMf: f(OUR_MF),
  date: f('2026-05-06'),
  number: f('2026024748'),
  currency: f('TND'),
  rates: [{ ratePercent: '7', base: '777,140', tva: '54,400' }],
  totalHt: f('777,140'),
  totalTva: f('54,400'),
  stamp: f('1,000'),
  totalTtc: f('832,540'),
});

describe('who issued the document: a sale or a purchase', () => {
  it('U-746 our matricule under a "CLIENT" label that ends a line is not a sale', () => {
    const s = suggestFromText(CLIENT_AT_LINE_END, OUR_MF);
    expect(s.direction).toBeUndefined();
  });

  it('U-747 without a client label, the text does not decide that it is a sale', () => {
    const s = suggestFromText(NO_CLIENT_LABEL, OUR_MF);
    expect(s.direction).toBeUndefined();
    expect(s.totalTtc?.value).toBe('832.540');
  });

  it('U-748 a text "sale" gives way when the model read another company as the issuer', () => {
    const textSale = { direction: { value: 'sale', text: 'MF 1234567AAM000' } } as const;
    const read = checkReading(supplierReading('7654321C/A/M/000'), '2026-12-13', OUR_MF);
    expect(read.suggestions.direction?.value).toBe('purchase');
    expect(mergeSuggestions(textSale, read.suggestions).direction?.value).toBe('purchase');
  });

  it('U-749 a text "sale" stays when the model could not read the issuer', () => {
    const textSale = { direction: { value: 'sale', text: 'MF 1234567AAM000' } } as const;
    const read = checkReading(supplierReading(null), '2026-12-13', OUR_MF);
    expect(mergeSuggestions(textSale, read.suggestions).direction?.value).toBe('sale');
  });
});
