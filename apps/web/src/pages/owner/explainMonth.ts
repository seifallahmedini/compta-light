import { Money, type MonthDetail } from '@compta/domain';
import { fr } from '../../i18n/fr';
import { monthName } from '../../lib/deadline';
import { formatAmount } from '../../lib/format';
import { longDate } from './explainForecast';

const t = fr.owner.month.explain;
const dt = (v: string) => `${formatAmount(v)} DT`;

/**
 * The month's figures in plain sentences, from the month's own numbers only (no AI, nothing
 * invented). Provisional first, then the TVA, the retenues, then the year's estimate.
 */
export function explainMonth(d: MonthDetail): string[] {
  const out: string[] = [];
  const f = d.figures;
  const name = monthName(Number(d.month.slice(5, 7)) - 1);
  const date = longDate(d.deadline.dueDate);

  const toProcess = d.checklist.blockers.inbox + d.checklist.blockers.foreignWithoutDinar;
  if (f.provisional && toProcess > 0) out.push(t.provisional(toProcess));

  if (Money.fromString(f.tvaDue).isPositive()) out.push(t.tvaDue(name, dt(f.tvaDue), date));
  else if (Money.fromString(f.newCredit).isPositive()) out.push(t.tvaCredit(name, dt(f.newCredit)));
  else out.push(t.tvaNone(name, date));

  if (Money.fromString(f.rsToPay).isPositive()) out.push(t.rsToPay(dt(f.rsToPay)));

  const certified = d.rs.lines.filter((l) => l.status === 'certified');
  if (certified.length) {
    const credited = Money.sum(certified.map((l) => Money.fromString(l.bookedAmount)));
    out.push(t.rsSuffered(dt(credited.toString())));
  }
  const missing = [
    ...new Set(d.rs.lines.filter((l) => l.status === 'missing').map((l) => l.partnerName)),
  ];
  if (missing.length) out.push(t.certificateMissing(missing));

  if (d.estimate) {
    if (d.estimate.nextInstalment) {
      const n = d.estimate.nextInstalment;
      out.push(t.instalment(dt(n.amount), longDate(n.dueDate)));
    }
    out.push(t.estimate(dt(d.estimate.tax)));
  }

  if (d.deadline.assumed) out.push(t.assumed);
  return out;
}
