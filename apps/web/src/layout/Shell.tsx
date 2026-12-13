import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { api } from '../api/client';
import { meQueryKey, useMe } from '../auth/useMe';
import { CreateFirmDialog } from '../pages/firm/CreateFirmDialog';
import { fetchFirm, firmQueryKey } from '../pages/firm/queries';
import { CompanyBanner } from './CompanyBanner';
import { BrandMark } from '../components/BrandMark';
import { Icon } from '../components/Icon';
import { ACCOUNTANT_NAV, OWNER_NAV } from './nav';
import { useViewMode } from './viewMode';
import { CommandPalette, usePaletteShortcut } from '../components/palette/CommandPalette';
import { fr } from '../i18n/fr';
import { UserMenu } from './UserMenu';
import { QueryErrorBanner } from '../components/QueryErrorBanner';
import { switchCompany } from '../pages/members/queries';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function Shell() {
  const me = useMe().data;
  const [view, setView] = useViewMode(me);
  const nav = view === 'owner' ? OWNER_NAV : ACCOUNTANT_NAV;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [creatingFirm, setCreatingFirm] = useState(false);
  const firm = useQuery({ queryKey: firmQueryKey, queryFn: fetchFirm, enabled: Boolean(me?.firm) });
  const firmClientIds = new Set((firm.data?.clients ?? []).map((c) => c.tenantId));
  const location = useLocation();
  // Not on the firm's own pages: there the portfolio is the context, not one client.
  const inFirmClient =
    Boolean(me?.firm && me.tenant && firmClientIds.has(me.tenant.id)) &&
    !location.pathname.startsWith('/cabinet');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  usePaletteShortcut(openPalette);

  const logout = useMutation({
    mutationFn: () => api('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      queryClient.setQueryData(meQueryKey, null);
      navigate('/connexion', { replace: true });
    },
  });

  const switchTo = useMutation({
    mutationFn: switchCompany,
    onSuccess: () => {
      // Everything cached belongs to the previous company.
      navigate('/', { replace: true });
      void queryClient.resetQueries();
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
          {me?.tenant ? (
            <div className="company">
              <span className="company-icon" aria-hidden="true">
                <Icon name="building" size={18} />
              </span>
              <span className="company-text">
                <span className="company-name">{me.tenant.name}</span>
                <span className="company-mf num">
                  {fr.nav.matricule} {me.tenant.matriculeFiscal}
                </span>
              </span>
            </div>
          ) : (
            me?.firm && (
              <div className="company">
                <span className="company-icon" aria-hidden="true">
                  <Icon name="users" size={18} />
                </span>
                <span className="company-text">
                  <span className="company-name">{me.firm.name}</span>
                  <span className="company-mf">{fr.firm.portfolio}</span>
                </span>
              </div>
            )
          )}
          {me?.tenant && (
            <nav aria-label={fr.nav.label}>
              {nav.map((group) => (
                <div key={group.label} className="nav-group">
                  <p className="nav-group-label">{group.label}</p>
                  <ul>
                    {group.items.map((item) => (
                      <li key={item.to}>
                        <NavLink to={item.to} end={item.end} onClick={() => setMenuOpen(false)}>
                          <Icon name={item.icon} size={18} />
                          {item.label}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          )}
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <button type="button" className="palette-trigger" onClick={openPalette}>
            <Icon name="search" size={16} />
            <span className="palette-trigger-text">{fr.palette.trigger}</span>
            <kbd>{isMac ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
          <span className="topbar-spacer" />
          {me && (
            <UserMenu
              me={me}
              onLogout={() => logout.mutate()}
              onSwitch={(id) => switchTo.mutate(id)}
              onPortfolio={() => navigate('/cabinet')}
              onCreateFirm={() => setCreatingFirm(true)}
              firmClientIds={firmClientIds}
              view={view}
              onView={(v) => {
                setView(v);
                navigate('/');
              }}
            />
          )}
        </header>
        <main className="content">
          {inFirmClient && me && <CompanyBanner me={me} />}
          <QueryErrorBanner />
          <Outlet context={{ view }} />
        </main>
      </div>
      <CommandPalette open={paletteOpen} onClose={closePalette} />
      {creatingFirm && <CreateFirmDialog onClose={() => setCreatingFirm(false)} />}
    </div>
  );
}
