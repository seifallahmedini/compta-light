import { Route, Routes } from 'react-router';
import { RequireAuth } from './auth/RequireAuth';
import { Shell } from './layout/Shell';
import { ChartOfAccounts } from './pages/chart/ChartOfAccounts';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { Signup } from './pages/Signup';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/connexion" element={<Login />} />
      <Route path="/inscription" element={<Signup />} />
      <Route
        element={
          <RequireAuth>
            <Shell />
          </RequireAuth>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="plan-comptable" element={<ChartOfAccounts />} />
      </Route>
    </Routes>
  );
}
