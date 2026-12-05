import type { Dashboard } from './schemas/dashboard.js';
import type { PortfolioStatus } from './schemas/firms.js';
import { READY_WINDOW_DAYS } from './todo.js';

/** Where a client file stands for its month to declare (as on its own dashboard). */
export function portfolioStatus(d: Dashboard): {
  status: PortfolioStatus;
  month: string;
  draftCount: number;
  earlierOpenMonths: string[];
  warnings: number;
} {
  const decl = d.declaration;
  const facts = {
    month: decl.month,
    draftCount: decl.draftCount,
    earlierOpenMonths: decl.earlierOpenMonths,
    warnings: decl.warnings,
  };
  if (decl.status === 'none') return { status: 'no_year', ...facts };
  if (decl.status === 'locked') return { status: 'declared', ...facts };
  if (decl.draftCount > 0 || decl.earlierOpenMonths.length > 0 || decl.warnings > 0) {
    return { status: 'blocked', ...facts };
  }
  return { status: decl.daysLeft <= READY_WINDOW_DAYS ? 'ready' : 'todo', ...facts };
}
