import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { api } from '../api/client';
import { meQueryKey, useMe } from '../auth/useMe';
import { BrandMark } from '../components/BrandMark';
import { ThemeSwitch } from '../components/ThemeSwitch';
import { fr } from '../i18n/fr';

const HomeIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
    <path
      d="M3 8.5 9 3.5l6 5V15H11v-4H7v4H3z"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
  </svg>
);

/** Only features that exist are listed (see docs/design.md). Later steps add entries here. */
const NAV = [{ to: '/', label: fr.nav.dashboard, end: true, icon: <HomeIcon /> }];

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
            <p className="company-name">{me?.tenant.name}</p>
            <p className="company-mf num">
              {fr.nav.matricule} {me?.tenant.matriculeFiscal}
            </p>
          </div>
          <nav aria-label={fr.nav.label}>
            <ul>
              {NAV.map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} end={item.end} onClick={() => setMenuOpen(false)}>
                    {item.icon}
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <ThemeSwitch />
          <div className="sidebar-foot">
            <p className="sidebar-user">
              {me?.user.fullName ?? me?.user.email}
              {me && <span className="sidebar-role">{fr.dashboard.roles[me.role]}</span>}
            </p>
            <button type="button" className="sidebar-logout" onClick={() => logout.mutate()}>
              {fr.nav.logout}
            </button>
          </div>
        </div>
      </aside>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
