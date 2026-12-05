import { Money, type Dashboard, type SystemAccountRole } from '@compta/domain';
import { Link } from 'react-router';
import { fr } from '../../i18n/fr';
import { formatAmount, formatDate } from '../../lib/format';
import { dayMonth, periodName } from './queries';

const t = fr.dashboard.figures;

/** "-250.000" → "− 250,000" (a real minus sign, spaced like the totals list). */
const signed = (v: string) => {
  const m = Money.fromString(v);
  return m.isNegative() ? `− ${formatAmount(m.abs().toString())}` : formatAmount(v);
};

interface Cell {
  key: string;
  label: string;
  amount: string;
  hint: string;
  to: string;
  emphasis?: boolean;
}

/** The book balances that matter every week, and what is due on the 28th, in one strip. */
export function Figures({
  dashboard,
  roles,
}: {
  dashboard: Dashboard;
  roles: Partial<Record<SystemAccountRole, string>>;
}) {
  const f = dashboard.figures;
  const date = formatDate(dashboard.today);
  const ledger = (role: SystemAccountRole) =>
    roles[role] ? `/etats/grand-livre?compte=${roles[role]}` : '/etats/balance';
  const balanceHint = (v: string) =>
    Money.fromString(v).isNegative() ? t.overdrawnAt(date) : t.balanceAt(date);
  const decl = dashboard.declaration;
  const due = dayMonth(decl.dueDate);

  const cells: Cell[] = [];
  if (f.bank !== null)
    cells.push({
      key: 'bank',
      label: t.bank,
      amount: f.bank,
      hint: balanceHint(f.bank),
      to: '/banque',
    });
  if (f.cash !== null)
    cells.push({
      key: 'cash',
      label: t.cash,
      amount: f.cash,
      hint: balanceHint(f.cash),
      to: ledger('CASH'),
    });
  if (f.clients !== null)
    cells.push({
      key: 'clients',
      label: t.clients,
      amount: f.clients,
      hint: t.clientsHint,
      to: ledger('CLIENTS'),
    });
  if (f.suppliers !== null)
    cells.push({
      key: 'suppliers',
      label: t.suppliers,
      amount: f.suppliers,
      hint: t.suppliersHint,
      to: ledger('SUPPLIERS'),
    });
  if (f.taxes) {
    const credit = Money.fromString(f.taxes.tvaCredit).isPositive();
    cells.push(
      credit
        ? {
            key: 'taxes',
            label: t.credit,
            amount: f.taxes.tvaCredit,
            hint: t.creditHint(formatAmount(f.taxes.toPay), due),
            to: `/declaration?mois=${decl.month}`,
            emphasis: true,
          }
        : {
            key: 'taxes',
            label: t.toPay(due),
            amount: f.taxes.toPay,
            hint: t.toPayHint(periodName(decl.month)),
            to: `/declaration?mois=${decl.month}`,
            emphasis: true,
          },
    );
  }
  if (cells.length === 0) return null;

  return (
    <section className="card figures" aria-labelledby="figures-title">
      <h2 id="figures-title" className="visually-hidden">
        {t.title}
      </h2>
      <div className="figures-row">
        {cells.map((c) => (
          <Link
            key={c.key}
            to={c.to}
            className="figure"
            data-key={c.key}
            data-emphasis={c.emphasis || undefined}
            data-negative={Money.fromString(c.amount).isNegative() || undefined}
          >
            <span className="figure-label">{c.label}</span>
            <span className="figure-amount num">{signed(c.amount)}</span>
            <span className="figure-hint">{c.hint}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
