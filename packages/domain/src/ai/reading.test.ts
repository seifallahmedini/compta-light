import { describe, expect, it } from 'vitest';
import { AiReadingSchema, checkReading, type AiReading } from './reading.js';

const f = (
  value: string | null,
  confidence: 'high' | 'medium' | 'low' = 'high',
  sourceText = value ?? '',
) => ({
  value,
  confidence,
  sourceText,
});

const reading = (over: Partial<AiReading> = {}): AiReading => ({
  documentType: 'invoice',
  supplierNamePrinted: f('PAPETERIE DU LAC'),
  supplierNameLatin: f('Papeterie du Lac'),
  supplierMf: f('7654321C/A/M/000'),
  clientName: f(null, 'low'),
  clientMf: f(null, 'low'),
  date: f('2026-11-18'),
  number: f('PL-2026-0412'),
  currency: f('TND'),
  rates: [{ ratePercent: '19', base: '100,000', tva: '19,000' }],
  totalHt: f('100,000'),
  totalTva: f('19,000'),
  stamp: f('1,000'),
  totalTtc: f('120,000'),
  ...over,
});
const TODAY = '2026-12-13';

describe('checkReading', () => {
  it('U-720 amounts become millimes whatever the separators', () => {
    for (const [printed, value] of [
      ['12,500', '12.500'],
      ['1.234,500', '1234.500'],
      ['12.5', '12.500'],
    ] as const) {
      const r = checkReading(
        reading({
          totalTtc: f(printed),
          totalHt: f(null),
          totalTva: f(null),
          stamp: f(null),
          rates: [],
        }),
        TODAY,
      );
      expect(r.suggestions.totalTtc?.value, printed).toBe(value);
    }
  });

  it('U-721 totals must agree, stamp included', () => {
    const ok = checkReading(reading(), TODAY);
    expect(ok.failed).toBe(false);
    expect(ok.suggestions.notes).toContain('TOTALS_WITH_STAMP');
    expect(ok.suggestions.totalTtc).toMatchObject({
      value: '120.000',
      confidence: 'high',
      source: 'ai',
    });
    const bad = checkReading(reading({ totalTtc: f('121,000') }), TODAY);
    expect(bad.failed).toBe(true);
    expect(bad.suggestions.notes).toContain('TOTALS_MISMATCH');
    expect(bad.suggestions.totalTtc?.confidence).toBe('low');
  });

  it('U-722 an unknown TVA rate is flagged', () => {
    const r = checkReading(
      reading({ rates: [{ ratePercent: '15', base: '100', tva: '15' }] }),
      TODAY,
    );
    expect(r.suggestions.notes).toContain('UNKNOWN_RATE');
    expect(r.suggestions.taxCode).toBeUndefined();
    expect(r.failed).toBe(true);
  });

  it('U-723 a future or implausible date is flagged', () => {
    const future = checkReading(reading({ date: f('2026-12-14') }), TODAY);
    expect(future.suggestions.notes).toContain('DATE_FUTURE');
    expect(future.suggestions.date?.confidence).toBe('low');
    const old = checkReading(reading({ date: f('1990-01-01') }), TODAY);
    expect(old.suggestions.notes).toContain('DATE_IMPLAUSIBLE');
    expect(
      checkReading(reading({ date: f('2026-02-30') }), TODAY).suggestions.date,
    ).toBeUndefined();
  });

  it('U-724 a malformed matricule fiscal is dropped', () => {
    expect(checkReading(reading(), TODAY).suggestions.partnerMf?.value).toBe('7654321CAM000');
    const r = checkReading(reading({ supplierMf: f('1234567I/A/M/000') }), TODAY);
    expect(r.suggestions.partnerMf).toBeUndefined();
    expect(r.suggestions.notes).toContain('MF_INVALID');
  });

  it('U-725 several TVA rates leave the rate to the owner', () => {
    const r = checkReading(
      reading({
        rates: [
          { ratePercent: '19', base: '100', tva: '19' },
          { ratePercent: '7', base: '50', tva: '3,500' },
        ],
        totalHt: f('150'),
        totalTva: f('22,500'),
        totalTtc: f('173,500'),
      }),
      TODAY,
    );
    expect(r.suggestions.notes).toContain('MIXED_RATES');
    expect(r.suggestions.taxCode).toBeUndefined();
    expect(r.failed).toBe(false);
    expect(checkReading(reading(), TODAY).suggestions.taxCode?.value).toBe('TVA19');
  });

  it('U-726 an Arabic name is proposed in Latin letters, the printed one kept as the source', () => {
    const r = checkReading(
      reading({
        supplierNamePrinted: f('مقهى الفنون'),
        supplierNameLatin: f('Café des Arts', 'medium'),
      }),
      TODAY,
    );
    expect(r.suggestions.partnerName).toMatchObject({
      value: 'Café des Arts',
      text: 'مقهى الفنون',
      confidence: 'medium',
      source: 'ai',
    });
  });

  it('U-727 the output schema refuses anything extra', () => {
    expect(() => AiReadingSchema.parse({ ...reading(), note: 'x' })).toThrow();
    expect(AiReadingSchema.parse(reading())).toBeTruthy();
  });

  it('a reading with no total fails, so the larger model gets a try', () => {
    const r = checkReading(
      reading({ totalTtc: f(null), totalHt: f(null), totalTva: f(null) }),
      TODAY,
    );
    expect(r.failed).toBe(true);
  });
});
