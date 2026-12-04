import type { ReactNode } from 'react';
import { BrandMark } from '../components/BrandMark';
import { LedgerSample } from '../components/LedgerSample';
import { ThemeSwitch } from '../components/ThemeSwitch';
import { fr } from '../i18n/fr';

/** Sign-in and sign-up: the form on the left, what the product does on the right. */
export function AuthLayout({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <div className="auth">
      <main className="auth-main">
        <header className="auth-header">
          <span className="brand">
            <BrandMark />
            {fr.app.name}
          </span>
          <ThemeSwitch />
        </header>
        <div className="auth-form">
          <h1>{title}</h1>
          <p className="auth-intro">{intro}</p>
          {children}
        </div>
      </main>
      <aside className="auth-aside">
        <div className="auth-aside-inner">
          <p className="auth-aside-title">{fr.auth.asideTitle}</p>
          <p className="auth-aside-text">{fr.auth.asideText}</p>
          <LedgerSample />
        </div>
      </aside>
    </div>
  );
}
