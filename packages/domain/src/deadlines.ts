/**
 * Tax and legal deadlines of a Tunisian company, as dated rules with their source. Dates are ISO
 * strings (YYYY-MM-DD) so the result doesn't depend on the browser's time zone. Dates are not
 * moved for weekends or public holidays: the UI asks to check the official calendar.
 */

/** Day of the month by which the monthly return (TVA, RS, timbre) is due. */
export const MONTHLY_DUE_DAY = 28;

export interface DeadlineProfile {
  /** Files the monthly return online (may move the due day; not applied yet, see the plan). */
  eFiler: boolean;
  /** Accounts audited by a commissaire aux comptes: IS return in June. */
  audited: boolean;
  /** Has employees: quarterly CNSS returns. */
  hasEmployees: boolean;
  /** Owes IS instalments this year (not in the first year: they follow last year's IS). */
  instalmentsDue?: boolean;
}

export const DEFAULT_DEADLINE_PROFILE: DeadlineProfile = {
  eFiler: false,
  audited: false,
  hasEmployees: false,
  instalmentsDue: false,
};

export type DeadlineCode =
  'MONTHLY_RETURN' | 'IS_RETURN' | 'IS_INSTALMENT' | 'RNE_FINANCIAL_STATEMENTS' | 'CNSS';

export interface DeadlineRule {
  code: DeadlineCode;
  label: string;
  /** Where the rule comes from: check it there when in doubt. */
  source: string;
  applies: (p: DeadlineProfile) => boolean;
  /** The deadlines falling in a calendar year, with the period each one covers. */
  inYear: (year: number, p: DeadlineProfile) => { dueDate: string; period: string }[];
}

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

export const DEADLINE_RULES: readonly DeadlineRule[] = [
  {
    code: 'MONTHLY_RETURN',
    label: 'Déclaration mensuelle (TVA, retenues à la source, timbre)',
    source: 'https://taxsummaries.pwc.com/Tunisia/Corporate/Tax-administration',
    applies: () => true,
    inYear: (y) =>
      Array.from({ length: 12 }, (_, i) => ({
        dueDate: iso(y, i + 1, MONTHLY_DUE_DAY),
        // Due in month m for month m - 1.
        period: i === 0 ? `${y - 1}-12` : `${y}-${pad(i)}`,
      })),
  },
  {
    code: 'IS_RETURN',
    label: 'Déclaration annuelle de l’impôt sur les sociétés',
    source: 'https://taxsummaries.pwc.com/Tunisia/Corporate/Tax-administration',
    applies: () => true,
    inYear: (y, p) => [{ dueDate: iso(y, p.audited ? 6 : 3, 25), period: String(y - 1) }],
  },
  {
    code: 'IS_INSTALMENT',
    label: 'Acompte provisionnel de l’impôt sur les sociétés',
    source: 'https://taxsummaries.pwc.com/tunisia/corporate/tax-administration',
    applies: (p) => p.instalmentsDue === true,
    inYear: (y) => [6, 9, 12].map((m, i) => ({ dueDate: iso(y, m, 28), period: `${y}-A${i + 1}` })),
  },
  {
    code: 'RNE_FINANCIAL_STATEMENTS',
    label: 'Dépôt des états financiers au RNE',
    source:
      'https://www.tunisienumerique.com/tunisie-le-rne-fixe-au-31-juillet-2026-la-date-limite-de-depot-des-etats-financiers-2025/',
    applies: () => true,
    inYear: (y) => [{ dueDate: iso(y, 7, 31), period: String(y - 1) }],
  },
  {
    code: 'CNSS',
    label: 'Déclaration trimestrielle des salaires à la CNSS',
    source:
      'https://idaraty.tn/public/index.php/fr/procedures/adhesion-au-service-de-teledeclaration-de-salaires-et-telepaiement-de-cotisations-cnss',
    applies: (p) => p.hasEmployees,
    inYear: (y) =>
      [1, 4, 7, 10].map((m, i) => ({
        dueDate: iso(y, m, 15),
        period: i === 0 ? `${y - 1}-T4` : `${y}-T${i}`,
      })),
  },
];

export interface Deadline {
  code: DeadlineCode;
  label: string;
  dueDate: string;
  /** "2026-11" (a month), "2026-T4" (a quarter), "2026-A2" (an instalment) or "2026" (a year). */
  period: string;
  /** Whole days from today (0 = due today). */
  daysLeft: number;
  source: string;
}

const dayNumber = (isoDate: string) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!) / 86_400_000;
};

/** The next deadlines from `today` (inclusive), sorted by date. */
export function upcomingDeadlines(
  today: string,
  profile: DeadlineProfile = DEFAULT_DEADLINE_PROFILE,
  count = 5,
): Deadline[] {
  const year = Number(today.slice(0, 4));
  const all: Deadline[] = [];
  for (const rule of DEADLINE_RULES) {
    if (!rule.applies(profile)) continue;
    for (const y of [year, year + 1, year + 2]) {
      for (const o of rule.inYear(y, profile)) {
        if (o.dueDate < today) continue;
        all.push({
          code: rule.code,
          label: rule.label,
          dueDate: o.dueDate,
          period: o.period,
          daysLeft: dayNumber(o.dueDate) - dayNumber(today),
          source: rule.source,
        });
      }
    }
  }
  return all.sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, count);
}

export interface MonthlyDeadline {
  /** The month being declared, YYYY-MM. */
  declaredMonth: string;
  dueDate: string;
  daysLeft: number;
}

/** The next monthly return, seen from `today`: the previous month until the 28th. */
export function monthlyDeadline(today: string): MonthlyDeadline {
  const next = upcomingDeadlines(today, DEFAULT_DEADLINE_PROFILE, 20).find(
    (d) => d.code === 'MONTHLY_RETURN',
  )!;
  return { declaredMonth: next.period, dueDate: next.dueDate, daysLeft: next.daysLeft };
}
