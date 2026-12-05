import { useMe } from '../../auth/useMe';
import { fr } from '../../i18n/fr';

/** The firm's portfolio of client files (filled in by step 8 of the accountant-platform plan). */
export function PortfolioPage() {
  const me = useMe().data;
  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{fr.firm.portfolio}</h1>
          {me?.firm && <p className="page-subtitle">{me.firm.name}</p>}
        </div>
      </header>
    </div>
  );
}
