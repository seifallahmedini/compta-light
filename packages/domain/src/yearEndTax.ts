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
