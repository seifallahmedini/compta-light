import { describe, expect, it } from 'vitest';
import type { Account } from '@compta/domain';
import { defaultExpanded, pathTo, visibleRows } from './tree';

const acc = (code: string, parent: string | null, extra: Partial<Account> = {}): Account => ({
  id: code,
  code,
  label: `Compte ${code}`,
  parentId: parent,
  isPostable: false,
  isArchived: false,
  role: null,
  ...extra,
});
const A = [
  acc('41', null),
  acc('411', '41'),
  acc('4111', '411', { label: 'Clients ventes' }),
  acc('60', null),
  acc('606', '60'),
];

describe('chart tree', () => {
  it('shows children of expanded accounts only', () => {
    const rows = visibleRows(A, {
      query: '',
      cls: null,
      showArchived: false,
      expanded: defaultExpanded(A),
    });
    expect(rows.map((r) => r.account.code)).toEqual(['41', '411', '60', '606']);
    expect(rows.find((r) => r.account.code === '411')).toMatchObject({
      depth: 1,
      hasChildren: true,
    });
  });

  it('a search shows matches with their ancestors, even when collapsed', () => {
    const rows = visibleRows(A, {
      query: 'ventes',
      cls: null,
      showArchived: false,
      expanded: new Set(),
    });
    expect(rows.map((r) => r.account.code)).toEqual(['41', '411', '4111']);
  });

  it('finds the path to an account', () => {
    expect(pathTo(A, '4111')).toEqual(['411', '41']);
  });
});
