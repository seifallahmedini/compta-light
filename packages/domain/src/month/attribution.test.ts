import { describe, expect, it } from 'vitest';
import { documentMonth } from './attribution.js';

describe('month of a document', () => {
  it('U-807 a certificate or a statement keeps its explicit month', () => {
    expect(
      documentMonth({
        kind: 'rs_certificate',
        month: '2026-11',
        createdAt: '2026-12-02T08:00:00Z',
      }),
    ).toBe('2026-11');
    expect(
      documentMonth({
        kind: 'bank_statement',
        month: '2026-10',
        createdAt: '2026-12-02T08:00:00Z',
      }),
    ).toBe('2026-10');
  });

  it('U-808 a receipt takes the month of its read date, else its upload month', () => {
    const base = { kind: 'receipt' as const, createdAt: '2026-12-02T08:00:00Z' };
    expect(documentMonth({ ...base, proposalDate: '2026-11-30' })).toBe('2026-11');
    expect(documentMonth({ ...base, proposalDate: null })).toBe('2026-12');
    expect(documentMonth({ ...base })).toBe('2026-12');
  });
});
