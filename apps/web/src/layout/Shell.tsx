import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { api } from '../api/client';
import { meQueryKey, useMe } from '../auth/useMe';
import { BrandMark } from '../components/BrandMark';
import { Icon, type IconName } from '../components/Icon';
import { fr } from '../i18n/fr';
import { UserMenu } from './UserMenu';

/** Only features that exist are listed (see docs/design.md). Later steps add entries here. */
const NAV: { to: string; label: string; end?: boolean; icon: IconName }[] = [
  { to: '/', label: fr.nav.dashboard, end: true, icon: 'home' },
  { to: '/plan-comptable', label: fr.nav.chart, icon: 'book' },
  { to: '/exercices', label: fr.nav.fiscalYears, icon: 'calendar' },
];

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
          <span className="brand">
            <BrandMark size={26} />
            {fr.app.name}
          </span>
          <button
            type="button"
            className="menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="sidebar-body"
            onClick={() => setMenuOpen((o) => !o)}
          >
            Menu
          </button>
        </div>
        <div id="sidebar-body" className="sidebar-body">
          <div className="company">
            <span className="company-icon" aria-hidden="true">
              <Icon name="building" size={18} />
            </span>
            <span className="company-text">
              <span className="company-name">{me?.tenant.name}</span>
              <span className="company-mf num">
                {fr.nav.matricule} {me?.tenant.matriculeFiscal}
              </span>
            </span>
          </div>
          <nav aria-label={fr.nav.label}>
            <ul>
              {NAV.map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} end={item.end} onClick={() => setMenuOpen(false)}>
                    <Icon name={item.icon} size={18} />
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <span className="topbar-spacer" />
          {me && <UserMenu me={me} onLogout={() => logout.mutate()} />}
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
