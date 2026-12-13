import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { fr } from '../../i18n/fr';
import { setPreference } from '../../lib/theme';
import { accountsQueryKey, fetchAccounts, normalize } from '../../pages/chart/queries';
import { Icon, type IconName } from '../Icon';

interface Command {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: IconName;
  keywords: string;
  run: () => void;
}

/** Ctrl/⌘ K anywhere in the app: jump to a page, an account, or run a quick action. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = fr.palette;
  const navigate = useNavigate();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const accounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts, enabled: open });

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      requestAnimationFrame(() => input.current?.focus());
    }
  }, [open]);

  const commands = useMemo<Command[]>(() => {
    const go = (to: string) => () => {
      onClose();
      navigate(to);
    };
    const theme = (value: 'light' | 'dark' | 'system') => () => {
      setPreference(value);
      onClose();
    };
    const base: Command[] = [
      {
        id: 'p-home',
        group: t.pages,
        label: fr.nav.dashboard,
        icon: 'home',
        keywords: 'accueil tableau bord',
        run: go('/'),
      },
      {
        id: 'p-owner-documents',
        group: t.pages,
        label: fr.owner.nav.documents,
        icon: 'inbox',
        keywords: 'documents justificatifs factures recus photo ajouter el fatoora',
        run: go('/gerant/documents'),
      },
      {
        id: 'p-owner-months',
        group: t.pages,
        label: fr.owner.month.nav,
        icon: 'calendar',
        keywords:
          'mois mensuel cloture clotuer releve bancaire certificats retenue tva declaration',
        run: go('/gerant/mois'),
      },
      {
        id: 'p-owner-taxes',
        group: t.pages,
        label: fr.owner.nav.taxes,
        icon: 'percent',
        keywords: 'impots is acomptes provisionnels mettre de cote estimation fin annee',
        run: go('/gerant/impots'),
      },
      {
        id: 'p-owner-accountant',
        group: t.pages,
        label: fr.owner.nav.accountant,
        icon: 'users',
        keywords: 'mon comptable expert dossier annee telecharger partager',
        run: go('/gerant/comptable'),
      },
      {
        id: 'p-entries',
        group: t.pages,
        label: fr.nav.entries,
        icon: 'pen',
        keywords: 'ecritures journal saisie',
        run: go('/ecritures'),
      },
      {
        id: 'p-balance',
        group: t.pages,
        label: fr.nav.trialBalance,
        icon: 'scale',
        keywords: 'balance generale etats soldes',
        run: go('/etats/balance'),
      },
      {
        id: 'p-ledger',
        group: t.pages,
        label: fr.nav.generalLedger,
        icon: 'ledger',
        keywords: 'grand livre compte mouvements etats',
        run: go('/etats/grand-livre'),
      },
      {
        id: 'p-journals',
        group: t.pages,
        label: fr.nav.journals,
        icon: 'list',
        keywords: 'journaux journal etats ventes achats banque',
        run: go('/etats/journaux'),
      },
      {
        id: 'p-partners',
        group: t.pages,
        label: fr.nav.partners,
        icon: 'users',
        keywords: 'tiers clients fournisseurs matricule',
        run: go('/tiers'),
      },
      {
        id: 'a-new-partner',
        group: t.actions,
        label: fr.partners.new,
        icon: 'plus',
        keywords: 'nouveau tiers client fournisseur ajouter',
        run: go('/tiers?nouveau=1'),
      },
      {
        id: 'p-declaration',
        group: t.pages,
        label: fr.nav.declaration,
        icon: 'receipt',
        keywords: 'declaration tva retenue source rs timbre cloture mois recapitulatif',
        run: go('/declaration'),
      },
      {
        id: 'p-members',
        group: t.pages,
        label: fr.nav.members,
        icon: 'key',
        keywords: 'membres inviter expert comptable acces utilisateurs equipe',
        run: go('/membres'),
      },
      {
        id: 'p-history',
        group: t.pages,
        label: fr.nav.history,
        icon: 'history',
        keywords: 'historique audit journal des actions qui a fait quoi traces',
        run: go('/historique'),
      },
      {
        id: 'p-bank',
        group: t.pages,
        label: fr.nav.bank,
        icon: 'bank',
        keywords: 'banque releve compte bancaire biat import',
        run: go('/banque'),
      },
      {
        id: 'p-chart',
        group: t.pages,
        label: fr.nav.chart,
        icon: 'book',
        keywords: 'plan comptable comptes',
        run: go('/plan-comptable'),
      },
      {
        id: 'p-system',
        group: t.pages,
        label: fr.chart.tabSystem,
        icon: 'book',
        keywords: 'comptes application tva banque',
        run: go('/plan-comptable?onglet=application'),
      },
      {
        id: 'p-fiscal',
        group: t.pages,
        label: fr.nav.fiscalYears,
        icon: 'calendar',
        keywords: 'exercices periodes annee',
        run: go('/exercices'),
      },
      {
        id: 'a-new-sale',
        group: t.actions,
        label: fr.quick.newSale,
        icon: 'plus',
        keywords: 'vente facture client saisie rapide',
        run: go('/ecritures/facture?type=vente'),
      },
      {
        id: 'a-new-purchase',
        group: t.actions,
        label: fr.quick.newPurchase,
        icon: 'plus',
        keywords: 'achat facture fournisseur saisie rapide',
        run: go('/ecritures/facture?type=achat'),
      },
      {
        id: 'a-import-teif',
        group: t.actions,
        label: fr.entries.importInvoices,
        icon: 'download',
        keywords: 'importer el fatoora teif xml facture fournisseur achat',
        run: go('/ecritures/import'),
      },
      {
        id: 'a-new-entry',
        group: t.actions,
        label: fr.entries.new,
        icon: 'plus',
        keywords: 'nouvelle ecriture saisir saisie',
        run: go('/ecritures/nouvelle'),
      },
      {
        id: 'a-open-year',
        group: t.actions,
        label: t.openYear,
        icon: 'plus',
        keywords: 'ouvrir exercice nouvelle annee',
        run: go('/exercices?ouvrir=1'),
      },
      {
        id: 'a-light',
        group: t.actions,
        label: t.themeLight,
        icon: 'sun',
        keywords: 'theme clair lumineux',
        run: theme('light'),
      },
      {
        id: 'a-dark',
        group: t.actions,
        label: t.themeDark,
        icon: 'moon',
        keywords: 'theme sombre nuit',
        run: theme('dark'),
      },
      {
        id: 'a-auto',
        group: t.actions,
        label: t.themeAuto,
        icon: 'sun',
        keywords: 'theme auto systeme',
        run: theme('system'),
      },
    ];
    const all = accounts.data ?? [];
    const byId = new Map(all.map((a) => [a.id, a]));
    const accountCommands: Command[] = all
      .filter((a) => !a.isArchived)
      .map((a) => ({
        id: `acc-${a.id}`,
        group: t.accounts,
        label: `${a.code} ${a.label}`,
        hint: a.role ? fr.chart.roles[a.role] : a.isPostable ? fr.chart.postable : fr.chart.heading,
        icon: 'book' as IconName,
        // Code first (so "53" ranks its accounts first), then the label, the parent's label and the role,
        // so "banque" also finds 5321 "Comptes en dinars".
        keywords: [
          a.code,
          a.label,
          a.parentId ? byId.get(a.parentId)?.label : '',
          a.role ? fr.chart.roles[a.role] : '',
        ].join(' '),
        run: go(`/plan-comptable?compte=${a.code}`),
      }));
    return [...base, ...accountCommands];
  }, [accounts.data, navigate, onClose, t]);

  const results = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return commands.filter((c) => c.group !== t.accounts);
    const words = q.split(/\s+/);
    return commands
      .filter((c) => words.every((w) => normalize(c.keywords).includes(w)))
      .sort((a, b) => Number(b.keywords.startsWith(q)) - Number(a.keywords.startsWith(q)))
      .slice(0, 50);
  }, [commands, query, t.accounts]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, listId]);

  if (!open) return null;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      results[active]?.run();
    }
  };

  let lastGroup = '';
  return (
    <div
      className="modal-backdrop palette-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label={t.label}>
        <div className="palette-input">
          <Icon name="search" size={18} />
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
            aria-label={t.label}
            placeholder={t.placeholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <kbd>Échap</kbd>
        </div>
        <ul id={listId} role="listbox" className="palette-list" aria-label={t.label}>
          {results.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : null;
            lastGroup = c.group;
            return (
              <li key={c.id} role="presentation">
                {header && <p className="palette-group">{header}</p>}
                <div
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className="palette-item"
                  onMouseMove={() => setActive(i)}
                  onClick={c.run}
                >
                  <Icon name={c.icon} size={16} />
                  <span className="palette-label">{c.label}</span>
                  {c.hint && <span className="palette-hint">{c.hint}</span>}
                </div>
              </li>
            );
          })}
        </ul>
        {results.length === 0 && <p className="palette-empty">{t.empty(query)}</p>}
        <p className="palette-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> {t.move}
          </span>
          <span>
            <kbd>Entrée</kbd> {t.open}
          </span>
        </p>
      </div>
    </div>
  );
}

/** Opens the palette on Ctrl+K / ⌘K. */
export function usePaletteShortcut(onOpen: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpen();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onOpen]);
}
