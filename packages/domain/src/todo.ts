import type { Dashboard } from './schemas/dashboard.js';

/** The declaration shows as "ready" this many days before its deadline. */
export const READY_WINDOW_DAYS = 10;

export type TodoItem =
  | { code: 'NO_FISCAL_YEAR'; count: 1; tone: 'block' }
  | {
      code: 'DECLARATION_BLOCKED';
      count: number;
      tone: 'block';
      month: string;
      draftCount: number;
      earlierOpenMonths: string[];
    }
  | { code: 'DECLARATION_WARNINGS'; count: number; tone: 'block'; month: string }
  | { code: 'TEIF_PENDING'; count: number; tone: 'todo' }
  | {
      code: 'BANK_UNMATCHED';
      count: number;
      tone: 'todo';
      bankAccountId: string;
      bankLabel: string;
    }
  | { code: 'DRAFTS'; count: number; tone: 'todo' }
  | { code: 'MISSING_DOCUMENTS'; count: number; tone: 'todo' }
  | { code: 'DECLARATION_READY'; count: 1; tone: 'ready'; month: string; daysLeft: number };

/** What is left to do, most pressing first; nothing with a count of zero. */
export function buildTodo(d: Dashboard): TodoItem[] {
  const items: TodoItem[] = [];
  const decl = d.declaration;
  if (!d.hasCurrentFiscalYear) items.push({ code: 'NO_FISCAL_YEAR', count: 1, tone: 'block' });

  const open = decl.status === 'open';
  const blockers = decl.draftCount + decl.earlierOpenMonths.length;
  if (open && blockers > 0) {
    items.push({
      code: 'DECLARATION_BLOCKED',
      count: blockers,
      tone: 'block',
      month: decl.month,
      draftCount: decl.draftCount,
      earlierOpenMonths: decl.earlierOpenMonths,
    });
  }
  if (open && decl.warnings > 0) {
    items.push({
      code: 'DECLARATION_WARNINGS',
      count: decl.warnings,
      tone: 'block',
      month: decl.month,
    });
  }
  if (d.teifPending > 0) items.push({ code: 'TEIF_PENDING', count: d.teifPending, tone: 'todo' });
  for (const b of d.bankAccounts) {
    if (b.unmatched > 0) {
      items.push({
        code: 'BANK_UNMATCHED',
        count: b.unmatched,
        tone: 'todo',
        bankAccountId: b.id,
        bankLabel: b.label,
      });
    }
  }
  if (d.drafts > 0) items.push({ code: 'DRAFTS', count: d.drafts, tone: 'todo' });
  if (d.missingDocuments) {
    items.push({ code: 'MISSING_DOCUMENTS', count: d.missingDocuments, tone: 'todo' });
  }
  if (open && blockers === 0 && decl.warnings === 0 && decl.daysLeft <= READY_WINDOW_DAYS) {
    items.push({
      code: 'DECLARATION_READY',
      count: 1,
      tone: 'ready',
      month: decl.month,
      daysLeft: decl.daysLeft,
    });
  }
  return items;
}
