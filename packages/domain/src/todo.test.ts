import { describe, expect, it } from 'vitest';
import type { Dashboard } from './schemas/dashboard.js';
import { buildTodo } from './todo.js';

const quiet: Dashboard = {
  today: '2026-12-05',
  hasCurrentFiscalYear: true,
  drafts: 0,
  teifPending: 0,
  bankAccounts: [],
  declaration: {
    month: '2026-11',
    dueDate: '2026-12-28',
    daysLeft: 23,
    status: 'open',
    draftCount: 0,
    earlierOpenMonths: [],
    warnings: 0,
  },
  figures: { bank: '0.000', cash: null, clients: '0.000', suppliers: '0.000', taxes: null },
};
const with_ = (d: Partial<Dashboard>, decl: Partial<Dashboard['declaration']> = {}): Dashboard => ({
  ...quiet,
  ...d,
  declaration: { ...quiet.declaration, ...decl },
});

describe('buildTodo', () => {
  it('U-311 nothing to do for a quiet company', () => {
    expect(buildTodo(quiet)).toEqual([]);
  });

  it('U-312 items come blocking first, then imports, bank and drafts', () => {
    const items = buildTodo(
      with_(
        {
          hasCurrentFiscalYear: false,
          drafts: 4,
          teifPending: 2,
          bankAccounts: [{ id: 'b1', label: 'BIAT', unmatched: 5 }],
        },
        { draftCount: 1, warnings: 2 },
      ),
    );
    expect(items.map((i) => i.code)).toEqual([
      'NO_FISCAL_YEAR',
      'DECLARATION_BLOCKED',
      'DECLARATION_WARNINGS',
      'TEIF_PENDING',
      'BANK_UNMATCHED',
      'DRAFTS',
    ]);
    expect(items[1]).toMatchObject({ month: '2026-11', count: 1, tone: 'block' });
    expect(items[5]).toMatchObject({ count: 4, tone: 'todo' });
  });

  it('U-313 one bank item per account that has unmatched lines', () => {
    const items = buildTodo(
      with_({
        bankAccounts: [
          { id: 'b1', label: 'BIAT', unmatched: 3 },
          { id: 'b2', label: 'Attijari', unmatched: 0 },
        ],
      }),
    );
    expect(items).toEqual([
      { code: 'BANK_UNMATCHED', count: 3, tone: 'todo', bankAccountId: 'b1', bankLabel: 'BIAT' },
    ]);
  });

  it('U-314 ready to declare within 10 days of the deadline', () => {
    expect(buildTodo(with_({}, { daysLeft: 8 }))).toEqual([
      { code: 'DECLARATION_READY', count: 1, tone: 'ready', month: '2026-11', daysLeft: 8 },
    ]);
    expect(buildTodo(with_({}, { daysLeft: 11 }))).toEqual([]);
  });

  it('U-315 a blocked month is not ready', () => {
    const items = buildTodo(with_({}, { daysLeft: 3, earlierOpenMonths: ['2026-10'] }));
    expect(items).toEqual([
      {
        code: 'DECLARATION_BLOCKED',
        count: 1,
        tone: 'block',
        month: '2026-11',
        draftCount: 0,
        earlierOpenMonths: ['2026-10'],
      },
    ]);
  });

  it('U-316 a declared (locked) month, or one outside the fiscal years, asks nothing', () => {
    expect(buildTodo(with_({}, { status: 'locked', daysLeft: 2, warnings: 3 }))).toEqual([]);
    expect(buildTodo(with_({}, { status: 'none', daysLeft: 2, draftCount: 1 }))).toEqual([]);
  });
});
