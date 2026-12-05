import { z } from 'zod';
import { Money } from './money.js';
import type { SystemAccountRole } from './systemAccounts.js';
import { computeTax, rateFor, type TaxRate } from './tax.js';

/**
 * Monthly TVA and withholding summary, built from the posted lines of a month.
 *
 * - Bases come from the revenue (class 7) and expense or fixed-asset (classes 6 and 2) lines
 *   that carry a TVA code; tax amounts come from the TVA accounts. Lines without a tax code on
 *   the TVA accounts are settlements (OD) and are left out.
 * - Every amount is signed by its normal side, so an entry and its reversal cancel out, and a
 *   reversal posted in a later month lowers that month.
 * - `net = collected − deductible − previousCredit`: positive is TVA due, negative a new credit.
 */
export interface TaxSummaryLine {
  entryId: string;
  journalType: 'sales' | 'purchases' | 'bank' | 'cash' | 'general';
  accountCode: string;
  /** The system role of the line's account, if any. */
  role: SystemAccountRole | null;
  debit: string;
  credit: string;
  taxCode: string | null;
  taxBase: string | null;
  partnerId: string | null;
  partnerName: string | null;
  partnerMf: string | null;
}

export const TaxRowSchema = z.object({
  code: z.string(),
  label: z.string(),
  rateBp: z.number().nullable(),
  base: z.string(),
  tax: z.string(),
});
export type TaxRow = z.infer<typeof TaxRowSchema>;

export const WithholdingRowSchema = z.object({
  code: z.string(),
  label: z.string(),
  rateBp: z.number().nullable(),
  base: z.string(),
  amount: z.string(),
  partners: z.array(
    z.object({
      partnerId: z.string().nullable(),
      name: z.string().nullable(),
      mf: z.string().nullable(),
      base: z.string(),
      amount: z.string(),
    }),
  ),
});
export type WithholdingRow = z.infer<typeof WithholdingRowSchema>;

export const TaxSummaryWarningSchema = z.discriminatedUnion('code', [
  /** TVA posted on a sales, purchases or bank entry without a tax code: not in the return. */
  z.object({ code: z.literal('UNTAGGED_TVA'), lines: z.number(), amount: z.string() }),
  /** The tax of a rate does not match its base × rate (beyond rounding): check manual entries. */
  z.object({
    code: z.literal('TAX_MISMATCH'),
    section: z.enum(['collected', 'deductible', 'deductibleFixedAssets']),
    taxCode: z.string(),
    expected: z.string(),
    actual: z.string(),
  }),
]);
export type TaxSummaryWarning = z.infer<typeof TaxSummaryWarningSchema>;

export const TaxSummarySchema = z.object({
  month: z.string(),
  from: z.string(),
  to: z.string(),
  tva: z.object({
    collected: z.array(TaxRowSchema),
    collectedTotal: z.string(),
    deductible: z.array(TaxRowSchema),
    deductibleFixedAssets: z.array(TaxRowSchema),
    deductibleTotal: z.string(),
    previousCredit: z.string(),
    net: z.string(),
    due: z.string(),
    newCredit: z.string(),
  }),
  withholding: z.object({
    /** Withheld by the company on its suppliers: to pay to the tax office. */
    withheld: z.array(WithholdingRowSchema),
    withheldTotal: z.string(),
    /** Withheld by customers on the company's invoices: a tax credit. */
    suffered: z.array(WithholdingRowSchema),
    sufferedTotal: z.string(),
  }),
  stampDuty: z.string(),
  warnings: z.array(TaxSummaryWarningSchema),
});
export type TaxSummary = z.infer<typeof TaxSummarySchema>;

export interface TaxSummaryInput {
  /** YYYY-MM */
  month: string;
  lines: readonly TaxSummaryLine[];
  rates: readonly TaxRate[];
  /** Credit carried forward from the previous declared month. */
  previousCredit: string;
}

/** Each rate may round by half a millime per line: tolerate 5 millimes per entry. */
const ROUNDING_PER_ENTRY = 5n;

const TVA_SECTIONS = {
  TVA_COLLECTED: 'collected',
  TVA_DEDUCTIBLE: 'deductible',
  TVA_DEDUCTIBLE_FIXED_ASSETS: 'deductibleFixedAssets',
} as const;
type Section = (typeof TVA_SECTIONS)[keyof typeof TVA_SECTIONS];

export function monthRange(month: string): { from: string; to: string } {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw new Error(`Mois invalide : ${month}`);
  const last = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

export function buildTaxSummary(input: TaxSummaryInput): TaxSummary {
  const { from, to } = monthRange(input.month);
  const rate = (code: string) => {
    try {
      return rateFor(input.rates, code, to);
    } catch {
      return null;
    }
  };

  interface Acc {
    base: Money;
    tax: Money;
    entries: Set<string>;
  }
  const tva: Record<Section, Map<string, Acc>> = {
    collected: new Map(),
    deductible: new Map(),
    deductibleFixedAssets: new Map(),
  };
  const acc = (section: Section, code: string) => {
    let a = tva[section].get(code);
    if (!a)
      tva[section].set(code, (a = { base: Money.zero(), tax: Money.zero(), entries: new Set() }));
    return a;
  };

  interface RsAcc {
    base: Money;
    amount: Money;
    partners: Map<
      string,
      {
        partnerId: string | null;
        name: string | null;
        mf: string | null;
        base: Money;
        amount: Money;
      }
    >;
  }
  const rs = { withheld: new Map<string, RsAcc>(), suffered: new Map<string, RsAcc>() };

  let stampDuty = Money.zero();
  let untagged = { lines: 0, amount: Money.zero() };

  for (const l of input.lines) {
    const debit = Money.fromString(l.debit);
    const credit = Money.fromString(l.credit);
    const creditSide = credit.sub(debit);
    const debitSide = debit.sub(credit);

    // TVA amounts, on the TVA accounts.
    if (l.role && l.role in TVA_SECTIONS) {
      const section = TVA_SECTIONS[l.role as keyof typeof TVA_SECTIONS];
      const amount = section === 'collected' ? creditSide : debitSide;
      if (!l.taxCode) {
        if (l.journalType !== 'general') {
          untagged = { lines: untagged.lines + 1, amount: untagged.amount.add(amount) };
        }
        continue;
      }
      const a = acc(section, l.taxCode);
      a.tax = a.tax.add(amount);
      a.entries.add(l.entryId);
      continue;
    }

    // Withholding, on the RS accounts (settlements carry no tax code).
    if ((l.role === 'RS_PAYABLE' || l.role === 'RS_RECEIVABLE') && l.taxCode) {
      const withheld = l.role === 'RS_PAYABLE';
      const amount = withheld ? creditSide : debitSide;
      const base = signed(l.taxBase, amount);
      const map = withheld ? rs.withheld : rs.suffered;
      let r = map.get(l.taxCode);
      if (!r)
        map.set(l.taxCode, (r = { base: Money.zero(), amount: Money.zero(), partners: new Map() }));
      r.base = r.base.add(base);
      r.amount = r.amount.add(amount);
      const key = l.partnerId ?? '';
      const p = r.partners.get(key) ?? {
        partnerId: l.partnerId,
        name: l.partnerName,
        mf: l.partnerMf,
        base: Money.zero(),
        amount: Money.zero(),
      };
      p.base = p.base.add(base);
      p.amount = p.amount.add(amount);
      r.partners.set(key, p);
      continue;
    }

    if (l.role === 'STAMP_DUTY_COLLECTED' && l.journalType === 'sales') {
      stampDuty = stampDuty.add(creditSide);
      continue;
    }

    // Bases, on the revenue, expense and fixed-asset lines with a TVA code.
    if (!l.taxCode || rate(l.taxCode)?.kind === 'RS') continue;
    const cls = l.accountCode[0];
    if (cls === '7')
      acc('collected', l.taxCode).base = acc('collected', l.taxCode).base.add(creditSide);
    else if (cls === '6')
      acc('deductible', l.taxCode).base = acc('deductible', l.taxCode).base.add(debitSide);
    else if (cls === '2') {
      const a = acc('deductibleFixedAssets', l.taxCode);
      a.base = a.base.add(debitSide);
    }
  }

  const warnings: TaxSummaryWarning[] = [];
  const rows = (section: Section): TaxRow[] =>
    [...tva[section]]
      .filter(([, a]) => !a.base.isZero() || !a.tax.isZero())
      .map(([code, a]) => {
        const r = rate(code);
        if (r && r.kind === 'TVA') {
          const expected = computeTax(a.base, r.rateBp);
          const tolerance = Money.fromMillimes(
            ROUNDING_PER_ENTRY * BigInt(Math.max(1, a.entries.size)),
          );
          if (expected.sub(a.tax).abs().compare(tolerance) > 0) {
            warnings.push({
              code: 'TAX_MISMATCH',
              section,
              taxCode: code,
              expected: expected.toString(),
              actual: a.tax.toString(),
            });
          }
        }
        return {
          code,
          label: r?.label ?? code,
          rateBp: r?.rateBp ?? null,
          base: a.base.toString(),
          tax: a.tax.toString(),
        };
      })
      .sort(byRate);

  const collected = rows('collected');
  const deductible = rows('deductible');
  const deductibleFixedAssets = rows('deductibleFixedAssets');
  const total = (list: TaxRow[]) => Money.sum(list.map((r) => Money.fromString(r.tax)));
  const collectedTotal = total(collected);
  const deductibleTotal = total(deductible).add(total(deductibleFixedAssets));
  const previousCredit = Money.fromString(input.previousCredit);
  const net = collectedTotal.sub(deductibleTotal).sub(previousCredit);

  const rsRows = (map: Map<string, RsAcc>): WithholdingRow[] =>
    [...map]
      .filter(([, r]) => !r.amount.isZero() || !r.base.isZero())
      .map(([code, r]) => {
        const info = rate(code);
        return {
          code,
          label: info?.label ?? code,
          rateBp: info?.rateBp ?? null,
          base: r.base.toString(),
          amount: r.amount.toString(),
          partners: [...r.partners.values()]
            .filter((p) => !p.amount.isZero() || !p.base.isZero())
            .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'fr'))
            .map((p) => ({ ...p, base: p.base.toString(), amount: p.amount.toString() })),
        };
      })
      .sort(byRate);
  const withheld = rsRows(rs.withheld);
  const suffered = rsRows(rs.suffered);
  const rsTotal = (list: WithholdingRow[]) =>
    Money.sum(list.map((r) => Money.fromString(r.amount)));

  if (untagged.lines > 0) {
    warnings.unshift({
      code: 'UNTAGGED_TVA',
      lines: untagged.lines,
      amount: untagged.amount.toString(),
    });
  }

  return {
    month: input.month,
    from,
    to,
    tva: {
      collected,
      collectedTotal: collectedTotal.toString(),
      deductible,
      deductibleFixedAssets,
      deductibleTotal: deductibleTotal.toString(),
      previousCredit: previousCredit.toString(),
      net: net.toString(),
      due: (net.isPositive() ? net : Money.zero()).toString(),
      newCredit: (net.isNegative() ? net.neg() : Money.zero()).toString(),
    },
    withholding: {
      withheld,
      withheldTotal: rsTotal(withheld).toString(),
      suffered,
      sufferedTotal: rsTotal(suffered).toString(),
    },
    stampDuty: stampDuty.toString(),
    warnings,
  };
}

/** The base carries the sign of the amount it belongs to (a reversal lowers both). */
function signed(base: string | null, amount: Money): Money {
  const b = base ? Money.fromString(base).abs() : Money.zero();
  return amount.isNegative() ? b.neg() : b;
}

function byRate(
  a: { rateBp: number | null; code: string },
  b: { rateBp: number | null; code: string },
) {
  return (b.rateBp ?? -1) - (a.rateBp ?? -1) || a.code.localeCompare(b.code);
}

export const MonthTaxSummarySchema = z.object({
  summary: TaxSummarySchema,
  /** The declared month whose credit is carried forward, or null when there is none. */
  previousCreditMonth: z.string().nullable(),
  /** Draft entries dated in the month: not in the summary, and they block locking. */
  draftCount: z.number(),
  /** The month's period; null when no fiscal year covers it. */
  period: z
    .object({
      id: z.string(),
      status: z.enum(['open', 'locked']),
      lockedAt: z.string().nullable(),
      lockedBy: z.string().nullable(),
    })
    .nullable(),
});
export type MonthTaxSummary = z.infer<typeof MonthTaxSummarySchema>;

export const TaxSummaryQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Mois invalide (AAAA-MM)' }),
  format: z.enum(['json', 'pdf']).default('json'),
});

export const UnlockInputSchema = z.object({
  reason: z.string().trim().min(5, { message: 'Indiquez pourquoi le mois est rouvert' }).max(500),
});
export type UnlockInput = z.infer<typeof UnlockInputSchema>;
