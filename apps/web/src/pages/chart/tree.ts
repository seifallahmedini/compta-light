import type { Account } from '@compta/domain';
import { normalize } from './queries';

export interface TreeRow {
  account: Account;
  depth: number;
  hasChildren: boolean;
}

/**
 * Which rows to show. Without a search, a row shows when every ancestor is expanded.
 * With a search (or a class filter), matches show with their ancestors, whatever is collapsed.
 */
export function visibleRows(
  accounts: Account[],
  opts: { query: string; cls: string | null; showArchived: boolean; expanded: Set<string> },
): TreeRow[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const childCount = new Map<string, number>();
  for (const a of accounts) {
    if (a.parentId && (opts.showArchived || !a.isArchived)) {
      childCount.set(a.parentId, (childCount.get(a.parentId) ?? 0) + 1);
    }
  }
  const ancestors = (a: Account) => {
    const list: Account[] = [];
    let p = a.parentId ? byId.get(a.parentId) : undefined;
    while (p) {
      list.push(p);
      p = p.parentId ? byId.get(p.parentId) : undefined;
    }
    return list;
  };
  const q = normalize(opts.query.trim());
  const pool = accounts.filter(
    (a) => (opts.showArchived || !a.isArchived) && (!opts.cls || a.code.startsWith(opts.cls)),
  );

  let shown: Set<string>;
  if (q) {
    shown = new Set();
    for (const a of pool) {
      if (a.code.startsWith(q) || normalize(a.label).includes(q)) {
        shown.add(a.id);
        for (const anc of ancestors(a)) shown.add(anc.id);
      }
    }
  } else {
    shown = new Set(
      pool.filter((a) => ancestors(a).every((anc) => opts.expanded.has(anc.id))).map((a) => a.id),
    );
  }

  return pool
    .filter((a) => shown.has(a.id))
    .map((a) => ({
      account: a,
      depth: ancestors(a).length,
      hasChildren: (childCount.get(a.id) ?? 0) > 0,
    }));
}

/** By default the two-digit accounts are open, so the 3-digit headings show (about 170 rows). */
export const defaultExpanded = (accounts: Account[]) =>
  new Set(accounts.filter((a) => a.code.length === 2).map((a) => a.id));

/** Ids to expand so that the account with this code is visible. */
export function pathTo(accounts: Account[], code: string): string[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const target = accounts.find((a) => a.code === code);
  const ids: string[] = [];
  let p = target?.parentId ? byId.get(target.parentId) : undefined;
  while (p) {
    ids.push(p.id);
    p = p.parentId ? byId.get(p.parentId) : undefined;
  }
  return ids;
}
