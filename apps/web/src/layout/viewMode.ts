import { useCallback, useState } from 'react';
import type { Me } from '@compta/domain';

export type ViewMode = 'owner' | 'accountant';
export const VIEW_KEY = 'compta-view';

const stored = (): ViewMode | null => {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === 'owner' || v === 'accountant' ? v : null;
  } catch {
    return null;
  }
};

/**
 * Which navigation to show: owners get the owner space, accountants the full books, unless
 * the person chose otherwise in the account menu (remembered in this browser).
 */
export function useViewMode(me: Me | null | undefined): [ViewMode, (m: ViewMode) => void] {
  const [chosen, setChosen] = useState<ViewMode | null>(stored);
  const mode: ViewMode = chosen ?? (me?.role === 'owner' ? 'owner' : 'accountant');
  const set = useCallback((m: ViewMode) => {
    setChosen(m);
    try {
      localStorage.setItem(VIEW_KEY, m);
    } catch {
      // Private browsing: the choice lasts until the page is reloaded.
    }
  }, []);
  return [mode, set];
}
