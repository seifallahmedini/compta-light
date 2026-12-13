import { Money, type YearEndForecastView } from '@compta/domain';
import { fr } from '../../i18n/fr';
import { monthName } from '../../lib/deadline';
import { formatAmount } from '../../lib/format';

const t = fr.owner.taxes.explain;

/** "25 mars 2027". */
export const longDate = (iso: string) =>
  `${Number(iso.slice(8, 10))} ${monthName(Number(iso.slice(5, 7)) - 1)} ${iso.slice(0, 4)}`;
const dt = (v: string) => `${formatAmount(v)} DT`;

/**
 * The estimate in a few plain sentences, built only from the forecast's own figures (no AI,
 * nothing invented): the result, which tax applies and why, what is already paid, what is left.
 */
export function explainForecast(f: YearEndForecastView): string[] {
  const out: string[] = [];
  const result = Money.fromString(f.result);
  if (f.projectionNote === 'TOO_EARLY') out.push(t.tooEarly);
  const amount = dt(result.abs().toString());
  if (f.projected) {
    out.push(
      result.isNegative()
        ? t.projectedLoss(longDate(f.today), amount)
        : t.projectedProfit(longDate(f.today), amount),
    );
  } else {
    out.push(result.isNegative() ? t.loss(amount) : t.profit(amount));
  }
  out.push(
    f.applied === 'IS'
      ? t.isApplies(dt(f.is), dt(f.minimumTax))
      : t.minimumApplies(dt(f.is), dt(f.minimumTax)),
  );
  out.push(t.css(dt(f.css)));
  const rs = Money.fromString(f.rsSuffered);
  const inst = Money.fromString(f.instalmentCredit);
  if (rs.isPositive() || inst.isPositive())
    out.push(t.credits(dt(f.rsSuffered), dt(f.instalmentCredit)));
  const balance = Money.fromString(f.balance);
  out.push(
    balance.isNegative()
      ? t.surplus(dt(balance.abs().toString()))
      : t.balance(dt(f.balance), longDate(f.balanceDueDate)),
  );
  return out;
}

export interface NextAction {
  text: string;
  /** Where to do it, when it can be done in the app. */
  to?: string;
}

/** What to do now, most urgent first. */
export function nextActions(f: YearEndForecastView, missingDocuments: number): NextAction[] {
  const out: NextAction[] = [];
  f.instalments.forEach((i, n) => {
    if (i.status === 'overdue')
      out.push({ text: t.payOverdue(n + 1, dt(i.amount), longDate(i.dueDate)) });
  });
  const next = f.instalments.findIndex((i) => i.status === 'due');
  if (next >= 0) {
    const i = f.instalments[next]!;
    out.push({ text: t.planNext(next + 1, dt(i.amount), longDate(i.dueDate)) });
  }
  if (missingDocuments > 0) {
    out.push({ text: t.addMissing(missingDocuments), to: '/gerant/documents?vue=manquants' });
  }
  if (!f.previousIs) out.push({ text: t.previousIs });
  return out;
}
