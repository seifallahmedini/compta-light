import type { IconName } from '../components/Icon';
import { fr } from '../i18n/fr';

export interface NavItem {
  to: string;
  label: string;
  end?: boolean;
  icon: IconName;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** The full navigation: what the accountant works with. Only features that exist are listed. */
export const ACCOUNTANT_NAV: NavGroup[] = [
  {
    label: fr.nav.groupOverview,
    items: [
      { to: '/', label: fr.nav.dashboard, end: true, icon: 'home' },
      { to: '/declaration', label: fr.nav.declaration, icon: 'receipt' },
      { to: '/membres', label: fr.nav.members, icon: 'key' },
      { to: '/historique', label: fr.nav.history, icon: 'history' },
    ],
  },
  {
    label: fr.nav.groupBooks,
    items: [
      { to: '/ecritures', label: fr.nav.entries, icon: 'pen' },
      { to: '/tiers', label: fr.nav.partners, icon: 'users' },
      { to: '/banque', label: fr.nav.bank, icon: 'bank' },
      { to: '/plan-comptable', label: fr.nav.chart, icon: 'book' },
      { to: '/exercices', label: fr.nav.fiscalYears, icon: 'calendar' },
    ],
  },
  {
    label: fr.nav.groupReports,
    items: [
      { to: '/etats/balance', label: fr.nav.trialBalance, icon: 'scale' },
      { to: '/etats/grand-livre', label: fr.nav.generalLedger, icon: 'ledger' },
      { to: '/etats/journaux', label: fr.nav.journals, icon: 'list' },
    ],
  },
];

/** The owner space: four plain sections, no accounting vocabulary. */
export const OWNER_NAV: NavGroup[] = [
  {
    label: fr.owner.nav.group,
    items: [
      { to: '/', label: fr.owner.nav.home, end: true, icon: 'home' },
      { to: '/gerant/documents', label: fr.owner.nav.documents, icon: 'inbox' },
      { to: '/gerant/mois', label: fr.owner.month.nav, icon: 'calendar' },
      { to: '/gerant/impots', label: fr.owner.nav.taxes, icon: 'percent' },
      { to: '/gerant/comptable', label: fr.owner.nav.accountant, icon: 'users' },
    ],
  },
];
