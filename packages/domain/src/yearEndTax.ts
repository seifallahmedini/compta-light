import { Money } from './money.js';

/**
 * Year-end taxes of a company subject to IS (corporate tax), as dated rules with their source,
 * and an estimate of what the year will cost. The figures are an estimate for the owner: the
 * accountant confirms the rule table (plan open question 6). Changing a law means adding a row
 * with a new `validFrom` and closing the old one, never editing it.
 */

export type YearEndRuleCode =
  | 'IS_RATE'
  | 'MINIMUM_TAX_RATE'
  | 'MINIMUM_TAX_FLOOR'
  | 'CSS_RATE'
  | 'CSS_FLOOR'
  | 'INSTALMENT_SHARE';

interface RuleBase {
  code: YearEndRuleCode;
  label: string;
  source: string;
  validFrom: string;
  validTo: string | null;
}

export type YearEndRule =
  (RuleBase & { kind: 'rate'; rateBp: number }) | (RuleBase & { kind: 'amount'; amount: string });

const PWC_CIT = 'https://taxsummaries.pwc.com/tunisia/corporate/taxes-on-corporate-income';
const PWC_ADMIN = 'https://taxsummaries.pwc.com/tunisia/corporate/tax-administration';
const DELOITTE_LF2026 =
  'https://blog.avocats.deloitte.fr/tunisie-les-principales-mesures-de-la-loi-de-finances-pour-2026/';

export const YEAR_END_RULES: readonly YearEndRule[] = [
  {
    code: 'IS_RATE',
    kind: 'rate',
    rateBp: 2000,
    label: 'Impôt sur les sociétés, taux général',
    source: PWC_CIT,
    validFrom: '2025-01-01',
    validTo: null,
  },
  {
    code: 'MINIMUM_TAX_RATE',
    kind: 'rate',
    rateBp: 20,
    label: 'Impôt minimum, sur le chiffre d’affaires local TTC',
    source: PWC_CIT,
    validFrom: '2018-01-01',
    validTo: null,
  },
  {
    code: 'MINIMUM_TAX_FLOOR',
    kind: 'amount',
    amount: '500.000',
    label: 'Impôt minimum, plancher',
    source: PWC_CIT,
    validFrom: '2018-01-01',
    validTo: null,
  },
  {
    code: 'CSS_RATE',
    kind: 'rate',
    rateBp: 300,
    label: 'Contribution sociale de solidarité, sur le bénéfice',
    source: DELOITTE_LF2026,
    validFrom: '2026-01-01',
    validTo: null,
  },
  {
    code: 'CSS_FLOOR',
    kind: 'amount',
    amount: '400.000',
    label: 'Contribution sociale de solidarité, plancher',
    source: DELOITTE_LF2026,
    validFrom: '2026-01-01',
    validTo: null,
  },
  {
    code: 'INSTALMENT_SHARE',
    kind: 'rate',
    rateBp: 3000,
    label: 'Acompte provisionnel, part de l’impôt de l’année précédente',
    source: PWC_ADMIN,
    validFrom: '2018-01-01',
    validTo: null,
  },
];

export class YearEndError extends Error {
  constructor(
    readonly code: 'NO_RULE',
    message: string,
  ) {
    super(message);
    this.name = 'YearEndError';
  }
}

/** The rule in force on `date` (YYYY-MM-DD). */
export function yearEndRule(code: YearEndRuleCode, date: string): YearEndRule {
  const rule = YEAR_END_RULES.find(
    (r) => r.code === code && r.validFrom <= date && (r.validTo === null || date <= r.validTo),
  );
  if (!rule) throw new YearEndError('NO_RULE', `Aucune règle ${code} en vigueur le ${date}`);
  return rule;
}

const rateOf = (code: YearEndRuleCode, date: string): number => {
  const r = yearEndRule(code, date);
  if (r.kind !== 'rate') throw new Error(`${code} is not a rate`);
  return r.rateBp;
};

const amountOf = (code: YearEndRuleCode, date: string): Money => {
  const r = yearEndRule(code, date);
  if (r.kind !== 'amount') throw new Error(`${code} is not an amount`);
  return Money.fromString(r.amount);
};

/** Instalments fall on these days of the fiscal year's last calendar year. */
export const INSTALMENT_DATES = ['06-28', '09-28', '12-28'] as const;

/** Under this many days elapsed, a projection would mostly be noise. */
export const MIN_DAYS_FOR_PROJECTION = 30;

export interface YearEndInput {
  yearStart: string;
  yearEnd: string;
  today: string;
  /** Year to date, from the ledger. */
  turnoverHt: Money;
  turnoverTtc: Money;
  revenue: Money;
  expenses: Money;
  /** Withholding suffered on sales (RS_RECEIVABLE) and IS instalments paid, year to date. */
  rsSuffered: Money;
  instalmentsPaid: Money;
  /** Last year's IS; null for a first year (no instalments). */
  previousIs: Money | null;
  /** TVA of the month being declared. */
  tvaToPay: Money;
  project: boolean;
}

export type InstalmentStatus = 'paid' | 'overdue' | 'due';

export interface Instalment {
  dueDate: string;
  amount: Money;
  status: InstalmentStatus;
}

export interface YearEndForecast {
  yearStart: string;
  yearEnd: string;
  today: string;
  elapsedDays: number;
  yearDays: number;
  projected: boolean;
  projectionNote: 'TOO_EARLY' | null;
  turnoverHt: Money;
  turnoverTtc: Money;
  revenue: Money;
  expenses: Money;
  result: Money;
  is: Money;
  minimumTax: Money;
  taxDue: Money;
  applied: 'IS' | 'MINIMUM';
  css: Money;
  rsSuffered: Money;
  instalmentsPaid: Money;
  /** Instalments credited against the year's tax: the scheduled ones, or more if paid. */
  instalmentCredit: Money;
  previousIs: Money | null;
  instalments: Instalment[];
  /** Tax due + CSS − credits. Negative: a surplus. */
  balance: Money;
  balanceDueDate: string;
  toSetAside: { instalments: Money; balance: Money; tva: Money; total: Money };
  rules: YearEndRule[];
}

const dayNumber = (isoDate: string) => {
  const [y, mo, d] = isoDate.split('-').map(Number);
  return Date.UTC(y!, mo! - 1, d!) / 86_400_000;
};

/** amount × num / den, rounded half away from zero to the millime. */
const scale = (amount: Money, num: number, den: number): Money => {
  const p = amount.millimes * BigInt(num);
  const d = BigInt(den);
  const neg = p < 0n;
  const a = neg ? -p : p;
  let q = a / d;
  if ((a % d) * 2n >= d) q += 1n;
  return Money.fromMillimes(neg ? -q : q);
};

const max = (a: Money, b: Money) => (a.compare(b) >= 0 ? a : b);

/** Estimates the year's IS (or minimum tax), CSS, instalments and the amount to set aside. */
export function forecastYearEnd(input: YearEndInput): YearEndForecast {
  const ruleDate = input.yearEnd;
  const yearDays = dayNumber(input.yearEnd) - dayNumber(input.yearStart) + 1;
  const until = input.today < input.yearEnd ? input.today : input.yearEnd;
  const elapsedDays = Math.max(0, dayNumber(until) - dayNumber(input.yearStart) + 1);

  const tooEarly = elapsedDays < MIN_DAYS_FOR_PROJECTION;
  const projected = input.project && !tooEarly && elapsedDays < yearDays;
  const project = (x: Money) => (projected ? scale(x, yearDays, elapsedDays) : x);

  const turnoverHt = project(input.turnoverHt);
  const turnoverTtc = project(input.turnoverTtc);
  const revenue = project(input.revenue);
  const expenses = project(input.expenses);
  const result = revenue.sub(expenses);
  const profit = result.isPositive() ? result : Money.zero();

  const is = profit.percentOf(rateOf('IS_RATE', ruleDate));
  const minimumTax = max(
    turnoverTtc.percentOf(rateOf('MINIMUM_TAX_RATE', ruleDate)),
    amountOf('MINIMUM_TAX_FLOOR', ruleDate),
  );
  const applied = is.compare(minimumTax) >= 0 ? 'IS' : 'MINIMUM';
  const taxDue = applied === 'IS' ? is : minimumTax;
  const css = max(profit.percentOf(rateOf('CSS_RATE', ruleDate)), amountOf('CSS_FLOOR', ruleDate));

  const year = input.yearEnd.slice(0, 4);
  const instalments: Instalment[] = [];
  if (input.previousIs && input.previousIs.isPositive()) {
    const amount = input.previousIs.percentOf(rateOf('INSTALMENT_SHARE', ruleDate));
    let cumulative = Money.zero();
    for (const md of INSTALMENT_DATES) {
      const dueDate = `${year}-${md}`;
      cumulative = cumulative.add(amount);
      const status: InstalmentStatus =
        input.instalmentsPaid.compare(cumulative) >= 0
          ? 'paid'
          : dueDate < input.today
            ? 'overdue'
            : 'due';
      instalments.push({ dueDate, amount, status });
    }
  }
  const scheduled = Money.sum(instalments.map((i) => i.amount));
  const instalmentCredit = max(scheduled, input.instalmentsPaid);
  const remaining = max(scheduled.sub(input.instalmentsPaid), Money.zero());

  const balance = taxDue.add(css).sub(input.rsSuffered).sub(instalmentCredit);
  const balancePart = max(balance, Money.zero());
  const tva = max(input.tvaToPay, Money.zero());

  const rules = (
    [
      'IS_RATE',
      'MINIMUM_TAX_RATE',
      'MINIMUM_TAX_FLOOR',
      'CSS_RATE',
      'CSS_FLOOR',
      'INSTALMENT_SHARE',
    ] as const
  ).map((c) => yearEndRule(c, ruleDate));

  return {
    yearStart: input.yearStart,
    yearEnd: input.yearEnd,
    today: input.today,
    elapsedDays,
    yearDays,
    projected,
    projectionNote: input.project && tooEarly ? 'TOO_EARLY' : null,
    turnoverHt,
    turnoverTtc,
    revenue,
    expenses,
    result,
    is,
    minimumTax,
    taxDue,
    applied,
    css,
    rsSuffered: input.rsSuffered,
    instalmentsPaid: input.instalmentsPaid,
    instalmentCredit,
    previousIs: input.previousIs,
    instalments,
    balance,
    balanceDueDate: `${Number(year) + 1}-03-25`,
    toSetAside: {
      instalments: remaining,
      balance: balancePart,
      tva,
      total: remaining.add(balancePart).add(tva),
    },
    rules,
  };
}
