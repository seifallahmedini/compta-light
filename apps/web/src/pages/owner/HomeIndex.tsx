import { useOutletContext } from 'react-router';
import type { ViewMode } from '../../layout/viewMode';
import { Dashboard } from '../Dashboard';
import { OwnerHomePage } from './OwnerHomePage';

/** "/" is the owner's home in the owner view, the accountant's dashboard otherwise. */
export function HomeIndex() {
  const ctx = useOutletContext<{ view?: ViewMode } | undefined>();
  return ctx?.view === 'owner' ? <OwnerHomePage /> : <Dashboard />;
}
