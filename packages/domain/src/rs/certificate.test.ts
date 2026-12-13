import { describe, expect, it } from 'vitest';
import {
  RsCertificateReadingSchema,
  checkCertificate,
  type RsCertificateReading,
} from './certificate.js';

const f = (value: string | null, confidence: 'high' | 'medium' | 'low' = 'high') => ({
  value,
  confidence,
  sourceText: value ?? '',
});

const reading = (over: Partial<RsCertificateReading> = {}): RsCertificateReading => ({
  payerName: f('Société Lac Informatique'),
  payerMf: f('7654321C/A/M/000'),
  date: f('2026-11-20'),
  reference: f('RS-2026-0187'),
  base: f('1.000,000'),
  rate: f('1,5'),
  amount: f('15,000'),
  ...over,
});

const TODAY = '2026-12-13';

describe('RS certificate reading', () => {
  it('U-801 accepts a valid reading and keeps value, confidence and source text', () => {
    expect(RsCertificateReadingSchema.safeParse(reading()).success).toBe(true);
    const { suggestions, failed } = checkCertificate(reading(), TODAY);
    expect(failed).toBe(false);
    expect(suggestions.payerName?.value).toBe('Société Lac Informatique');
    expect(suggestions.base).toMatchObject({ value: '1000.000', source: 'ai' });
    expect(suggestions.rateBp?.value).toBe('150');
    expect(suggestions.amount).toMatchObject({ value: '15.000', confidence: 'high' });
    expect(suggestions.amount?.text).toBe('15,000');
    expect(suggestions.notes ?? []).toEqual([]);
  });

  it('U-802 the amount must equal base × rate', () => {
    const { suggestions, failed } = checkCertificate(reading({ amount: f('20,000') }), TODAY);
    expect(suggestions.notes).toContain('AMOUNT_MISMATCH');
    expect(suggestions.amount?.confidence).toBe('low');
    expect(suggestions.base?.confidence).toBe('low');
    expect(failed).toBe(true);
  });

  it('U-803 tolerates one millime of rounding', () => {
    const { suggestions, failed } = checkCertificate(
      reading({ base: f('333,333'), amount: f('5,000') }),
      TODAY,
    );
    expect(suggestions.notes ?? []).not.toContain('AMOUNT_MISMATCH');
    expect(failed).toBe(false);
  });

  it('U-804 checks the payer matricule fiscal', () => {
    const bad = checkCertificate(reading({ payerMf: f('1234567I/A/M/000') }), TODAY);
    expect(bad.suggestions.payerMf).toBeUndefined();
    expect(bad.suggestions.notes).toContain('MF_INVALID');
    const ok = checkCertificate(reading(), TODAY);
    expect(ok.suggestions.payerMf?.value).toBe('7654321CAM000');
  });

  it('U-805 flags a future or implausible date and lowers its confidence', () => {
    const future = checkCertificate(reading({ date: f('2026-12-14') }), TODAY);
    expect(future.suggestions.notes).toContain('DATE_FUTURE');
    expect(future.suggestions.date?.confidence).toBe('low');
    const old = checkCertificate(reading({ date: f('1990-05-02') }), TODAY);
    expect(old.suggestions.notes).toContain('DATE_IMPLAUSIBLE');
    expect(future.failed && old.failed).toBe(true);
  });

  it('U-806 an unusual rate is flagged, not rejected', () => {
    const { suggestions, failed } = checkCertificate(
      reading({ rate: f('4'), amount: f('40,000') }),
      TODAY,
    );
    expect(suggestions.notes).toContain('UNUSUAL_RATE');
    expect(suggestions.rateBp).toMatchObject({ value: '400', confidence: 'medium' });
    expect(failed).toBe(false);
  });

  it('a missing amount, base or rate is a failed reading', () => {
    expect(checkCertificate(reading({ amount: f(null, 'low') }), TODAY).failed).toBe(true);
    expect(checkCertificate(reading({ base: f(null, 'low') }), TODAY).failed).toBe(true);
    expect(checkCertificate(reading({ rate: f(null, 'low') }), TODAY).failed).toBe(true);
  });
});
