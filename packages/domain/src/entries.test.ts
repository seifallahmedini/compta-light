import { describe, expect, it } from 'vitest';
import { Money } from './money.js';
import { reverseLines, validateEntry, type EntryContext, type EntryDraft } from './entries.js';

const m = (s: string) => Money.fromString(s);
const ctx: EntryContext = {
  account: (id) =>
    ({
      '607': { code: '607', isPostable: true, isArchived: false },
      '401': { code: '4011', isPostable: true, isArchived: false },
      '41': { code: '41', isPostable: false, isArchived: false },
      old: { code: '6068', isPostable: true, isArchived: true },
    })[id],
  periodStatus: (date) =>
    date.startsWith('2027-03') ? 'locked' : date.startsWith('2027') ? 'open' : null,
};
const draft = (lines: EntryDraft['lines'], extra: Partial<EntryDraft> = {}): EntryDraft => ({
  date: '2027-01-15',
  label: 'Achat fournitures',
  lines,
  ...extra,
});
const codes = (d: EntryDraft) => validateEntry(d, ctx).map((e) => e.code);

describe('validateEntry', () => {
  it('U-013-01 accepts a balanced entry', () => {
    expect(
      validateEntry(
        draft([
          { accountId: '607', debit: m('100'), credit: null },
          { accountId: '401', debit: null, credit: m('100') },
        ]),
        ctx,
      ),
    ).toEqual([]);
  });

  it('U-013-02 rejects an unbalanced entry and reports the difference', () => {
    const errors = validateEntry(
      draft([
        { accountId: '607', debit: m('100'), credit: null },
        { accountId: '401', debit: null, credit: m('99.999') },
      ]),
      ctx,
    );
    expect(errors).toEqual([{ code: 'UNBALANCED', difference: '0.001' }]);
  });

  it('U-013-03 needs at least two lines', () => {
    expect(codes(draft([{ accountId: '607', debit: m('100'), credit: null }]))).toContain(
      'TOO_FEW_LINES',
    );
  });

  it('U-013-04 a line cannot have both a debit and a credit', () => {
    expect(
      codes(
        draft([
          { accountId: '607', debit: m('10'), credit: m('10') },
          { accountId: '401', debit: null, credit: m('0') },
        ]),
      ),
    ).toContain('LINE_BOTH_SIDES');
  });

  it('U-013-05 a line amount must be positive', () => {
    expect(
      codes(
        draft([
          { accountId: '607', debit: m('0'), credit: null },
          { accountId: '401', debit: null, credit: m('0') },
        ]),
      ),
    ).toContain('LINE_AMOUNT');
    expect(
      codes(
        draft([
          { accountId: '607', debit: m('-5'), credit: null },
          { accountId: '401', debit: null, credit: m('-5') },
        ]),
      ),
    ).toContain('LINE_AMOUNT');
  });

  it('U-013-06 rejects a heading (non-postable) account', () => {
    const errors = validateEntry(
      draft([
        { accountId: '41', debit: m('100'), credit: null },
        { accountId: '401', debit: null, credit: m('100') },
      ]),
      ctx,
    );
    expect(errors).toEqual([{ code: 'ACCOUNT_NOT_POSTABLE', line: 0, account: '41' }]);
  });

  it('U-013-07 rejects an archived account', () => {
    expect(
      codes(
        draft([
          { accountId: 'old', debit: m('1'), credit: null },
          { accountId: '401', debit: null, credit: m('1') },
        ]),
      ),
    ).toEqual(['ACCOUNT_ARCHIVED']);
  });

  it('U-013-08 rejects a date in a locked period', () => {
    expect(
      codes(
        draft(
          [
            { accountId: '607', debit: m('1'), credit: null },
            { accountId: '401', debit: null, credit: m('1') },
          ],
          { date: '2027-03-31' },
        ),
      ),
    ).toEqual(['PERIOD_LOCKED']);
  });

  it('U-013-09 rejects a date outside any fiscal year', () => {
    expect(
      codes(
        draft(
          [
            { accountId: '607', debit: m('1'), credit: null },
            { accountId: '401', debit: null, credit: m('1') },
          ],
          { date: '2030-01-01' },
        ),
      ),
    ).toEqual(['NO_PERIOD']);
  });

  it('requires a label and a valid date, and a known account', () => {
    expect(
      codes(
        draft(
          [
            { accountId: 'nope', debit: m('1'), credit: null },
            { accountId: '401', debit: null, credit: m('1') },
          ],
          { label: ' ', date: '2027-02-30' },
        ),
      ),
    ).toEqual(expect.arrayContaining(['LABEL_REQUIRED', 'INVALID_DATE', 'ACCOUNT_UNKNOWN']));
  });
});

describe('reverseLines', () => {
  it('U-013-10 swaps debit and credit on every line', () => {
    const lines = [
      { accountId: '607', debit: m('100'), credit: null, label: 'x' },
      { accountId: '401', debit: null, credit: m('100'), label: null },
    ];
    expect(reverseLines(lines)).toEqual([
      { accountId: '607', debit: null, credit: m('100'), label: 'x' },
      { accountId: '401', debit: m('100'), credit: null, label: null },
    ]);
  });
});
