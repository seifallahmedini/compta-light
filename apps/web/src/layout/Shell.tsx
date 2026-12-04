import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { api } from '../api/client';
import { meQueryKey, useMe } from '../auth/useMe';
import { fr } from '../i18n/fr';

/** Only features that exist are listed (see docs/design.md). Later steps add entries here. */
const NAV = [{ to: '/', label: fr.nav.dashboard, end: true }];

export function Shell() {
  const me = useMe().data;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const logout = useMutation({
    mutationFn: () => api('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      queryClient.setQueryData(meQueryKey, null);
      navigate('/connexion', { replace: true });
    },
  });

  return (
    <div className="shell">
      <aside className="sidebar" data-open={menuOpen}>
        <div className="sidebar-head">
          <span className="brand">{fr.app.name}</span>
          <button
            type="button"
            className="menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="main-nav"
            onClick={() => setMenuOpen((o) => !o)}
          >
            Menu
          </button>
        </div>
        <nav id="main-nav" aria-label={fr.nav.label}>
          <ul>
            {NAV.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.end} onClick={() => setMenuOpen(false)}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="sidebar-foot">
          <p className="sidebar-user">{me?.user.fullName ?? me?.user.email}</p>
          <button type="button" className="button-link" onClick={() => logout.mutate()}>
            {fr.nav.logout}
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <p className="topbar-company">{me?.tenant.name}</p>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
