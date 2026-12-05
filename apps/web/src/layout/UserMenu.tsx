import { useEffect, useId, useRef, useState } from 'react';
import type { Me } from '@compta/domain';
import { Icon } from '../components/Icon';
import { ThemeSwitch } from '../components/ThemeSwitch';
import { fr } from '../i18n/fr';

export function initials(person: Me | { fullName: string | null; email: string }): string {
  const who = 'user' in person ? person.user : person;
  const source = who.fullName?.trim() || who.email;
  const parts = source.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

/** Account menu in the top bar: who you are, theme, sign out. Closes on Escape and outside click. */
export function UserMenu({
  me,
  onLogout,
  onSwitch,
  onPortfolio,
  onCreateFirm,
}: {
  me: Me;
  onLogout: () => void;
  onSwitch?: (tenantId: string) => void;
  onPortfolio?: () => void;
  onCreateFirm?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  return (
    <div className="user-menu" ref={root}>
      <button
        ref={button}
        type="button"
        className="user-button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={fr.nav.account}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="avatar" aria-hidden="true">
          {initials(me)}
        </span>
        <span className="user-button-name">{me.user.fullName ?? me.user.email}</span>
        <Icon name="chevronDown" size={16} />
      </button>
      {open && (
        <div id={panelId} className="user-panel">
          <div className="user-panel-head">
            <p className="user-panel-name">{me.user.fullName ?? me.user.email}</p>
            <p className="user-panel-meta">{me.user.email}</p>
            {me.role && <p className="user-panel-meta">{fr.dashboard.roles[me.role]}</p>}
          </div>
          {(me.memberships.length > 1 || (!me.tenant && me.memberships.length > 0)) && (
            <div className="user-panel-section">
              <p className="user-panel-label">{fr.nav.switchCompany}</p>
              <ul className="company-switch" role="list">
                {me.memberships.map((m) => {
                  const current = m.tenantId === me.tenant?.id;
                  return (
                    <li key={m.tenantId}>
                      <button
                        type="button"
                        aria-current={current || undefined}
                        disabled={current}
                        onClick={() => {
                          setOpen(false);
                          onSwitch?.(m.tenantId);
                        }}
                      >
                        <span className="company-switch-name">{m.tenantName}</span>
                        <span className="company-switch-role">{fr.dashboard.roles[m.role]}</span>
                        {current && <Icon name="check" size={16} label={fr.nav.currentCompany} />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {me.firm ? (
            <button
              type="button"
              className="user-panel-action"
              onClick={() => {
                setOpen(false);
                onPortfolio?.();
              }}
            >
              <Icon name="building" size={18} />
              {fr.firm.portfolio}
            </button>
          ) : (
            <button
              type="button"
              className="user-panel-action"
              onClick={() => {
                setOpen(false);
                onCreateFirm?.();
              }}
            >
              <Icon name="plus" size={18} />
              {fr.firm.createFirm}
            </button>
          )}
          <div className="user-panel-section">
            <p className="user-panel-label">{fr.theme.label}</p>
            <ThemeSwitch />
          </div>
          <button type="button" className="user-panel-action" onClick={onLogout}>
            <Icon name="logout" size={18} />
            {fr.nav.logout}
          </button>
        </div>
      )}
    </div>
  );
}
