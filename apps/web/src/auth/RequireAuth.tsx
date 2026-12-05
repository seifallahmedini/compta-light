import type { ReactNode } from 'react';
import { Loading } from '../components/Loading';
import { Navigate, useLocation } from 'react-router';
import { useMe } from './useMe';

export function RequireAuth({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <Loading />;
  if (!me.data) return <Navigate to="/connexion" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}
