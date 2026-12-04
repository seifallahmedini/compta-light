import type { ReactNode } from 'react';
import { BrandMark } from '../components/BrandMark';
import { LedgerSample } from '../components/LedgerSample';
import { ThemeSwitch } from '../components/ThemeSwitch';
import { fr } from '../i18n/fr';

/** Sign-in and sign-up: the ledger on the left says what the product does; the form sits on the right. */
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
      <ThemeSwitch className="auth-theme" />
      <aside className="auth-ledger">
        <p className="auth-brand">
          <BrandMark />
          {fr.app.name}
        </p>
        <p className="auth-pitch">{fr.auth.pitch}</p>
        <LedgerSample />
      </aside>
      <main className="auth-form">
        <div className="auth-form-inner">
          <h1>{title}</h1>
          <p className="auth-intro">{intro}</p>
          {children}
        </div>
      </main>
    </div>
  );
}
