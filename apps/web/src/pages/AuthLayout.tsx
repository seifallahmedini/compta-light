import type { ReactNode } from 'react';
import { fr } from '../i18n/fr';

/** Sign-in and sign-up frame: the form sits on a ledger page, left-aligned. */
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
      <main className="auth-page">
        <p className="auth-brand">{fr.app.name}</p>
        <h1>{title}</h1>
        <p className="auth-intro">{intro}</p>
        {children}
      </main>
    </div>
  );
}
