import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AiReading } from '@compta/domain';
import { assertOutsideRepo, parseExpectedCsv, scoreReadings } from '../src/ai/eval.js';
import { CAFE_TICKET_READING } from '../src/ai/fake.js';

const TODAY = '2026-12-13';

const CSV = `file,partner,date,reference,total,rate
cafe.jpg,Café des Arts,2026-12-04,004512,"12,500",19
taxi.jpg,Taxi Ben Ali,2026-11-20,,8.000,0
telecom.pdf,Tunisie Telecom,2026-11-30,F-2026-77,"59,500",19
`;

const misread: AiReading = {
  ...CAFE_TICKET_READING,
  supplierNamePrinted: {
    value: 'TUNISIE TELECOM',
    confidence: 'high',
    sourceText: 'TUNISIE TELECOM',
  },
  supplierNameLatin: {
    value: 'Tunisie Telecom',
    confidence: 'high',
    sourceText: 'TUNISIE TELECOM',
  },
  supplierMf: { value: null, confidence: 'low', sourceText: '' },
  date: { value: '2026-11-30', confidence: 'high', sourceText: '30/11/2026' },
  number: { value: 'F-2026-78', confidence: 'medium', sourceText: 'F-2026-78' },
  rates: [{ ratePercent: '19', base: '50,000', tva: '9,500' }],
  totalHt: { value: '50,000', confidence: 'high', sourceText: '50,000' },
  totalTva: { value: '9,500', confidence: 'high', sourceText: '9,500' },
  totalTtc: { value: '59,500', confidence: 'high', sourceText: '59,500' },
};

describe('AI reading evaluation', () => {
  it('U-728 scores each field per model and lists the mismatches', () => {
    const rows = parseExpectedCsv(CSV);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toEqual({
      file: 'taxi.jpg',
      partner: 'Taxi Ben Ali',
      date: '2026-11-20',
      reference: '',
      total: '8.000',
      rate: '0',
    });

    const score = scoreReadings(
      'claude-haiku-5-5',
      rows,
      {
        'cafe.jpg': CAFE_TICKET_READING,
        'telecom.pdf': misread,
        // taxi.jpg: the reader failed
      },
      TODAY,
    );

    expect(score.model).toBe('claude-haiku-5-5');
    expect(score.files).toBe(3);
    expect(score.failed).toEqual(['taxi.jpg']);
    // Accuracy over all expected rows: a failed reading counts as wrong.
    expect(score.fields.partner).toEqual({ correct: 2, scored: 3 });
    expect(score.fields.date).toEqual({ correct: 2, scored: 3 });
    expect(score.fields.total).toEqual({ correct: 2, scored: 3 });
    expect(score.fields.rate).toEqual({ correct: 2, scored: 3 });
    // An empty expected reference is not scored.
    expect(score.fields.reference).toEqual({ correct: 1, scored: 2 });
    expect(score.mismatches).toContainEqual({
      file: 'telecom.pdf',
      field: 'reference',
      expected: 'F-2026-77',
      got: 'F-2026-78',
    });
    expect(score.mismatches.filter((m) => m.file === 'taxi.jpg')).toHaveLength(4);
    expect(score.mismatches.filter((m) => m.file === 'cafe.jpg')).toEqual([]);
  });

  it('U-728 rejects a CSV without the expected columns', () => {
    expect(() => parseExpectedCsv('file,total\na.jpg,1')).toThrow(/partner/);
  });

  it('U-729 refuses a folder inside the repository', () => {
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    expect(() => assertOutsideRepo(path.join(repo, 'e2e/fixtures'), repo)).toThrow(/hors du dépôt/);
    expect(() => assertOutsideRepo(repo, repo)).toThrow(/hors du dépôt/);
    expect(() => assertOutsideRepo('', repo)).toThrow();
    expect(() => assertOutsideRepo(path.join(os.tmpdir(), 'receipts'), repo)).not.toThrow();
  });
});
