import { Navigate, Outlet, useOutletContext } from 'react-router';
import { useMe } from './useMe';

/** Company pages: a firm member signed in without a client file open goes to the portfolio. */
export function RequireCompany() {
  const me = useMe().data;
  // The shell's context (the navigation view) passes through to the pages.
  const context = useOutletContext();
  if (me && !me.tenant) return <Navigate to="/cabinet" replace />;
  return <Outlet context={context} />;
}
