import { Navigate, Outlet } from 'react-router';
import { useMe } from './useMe';

/** Company pages: a firm member signed in without a client file open goes to the portfolio. */
export function RequireCompany() {
  const me = useMe().data;
  if (me && !me.tenant) return <Navigate to="/cabinet" replace />;
  return <Outlet />;
}
