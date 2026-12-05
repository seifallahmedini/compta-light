import { z } from 'zod';
import { Money } from './money.js';
import type { SystemAccountRole } from './systemAccounts.js';
import { computeTax, rateFor, TaxError, type TaxRate } from './tax.js';

/**
 * Quick entry: an invoice as the user reads it (lines HT with a tax code, timbre, RS)
 * becomes a balanced journal entry. The same function runs in the browser for the preview
 * and on the server, which recomputes everything before saving.
 */
const MoneyString = z.string().regex(/^\d+(\.\d{1,3})?$/, { message: 'Montant invalide' });
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'Date invalide' });

export const QuickEntryInputSchema = z.object({
  kind: z.enum(['sale', 'purchase']),
  date: IsoDate,
  /** Invoice number as printed. */
  reference: z.string().trim().min(1, { message: 'Numéro de facture requis' }).max(60),
  partnerId: z.string().uuid().nullish(),
  partnerName: z.string().trim().max(200).nullish(),
  lines: z
    .array(
      z.object({
        accountId: z.string().uuid({ message: 'Choisissez un compte' }),
        label: z.string().trim().max(200).nullish(),
        ht: MoneyString,
        taxCode: z.string().min(1),
      }),
    )
    .min(1)
    .max(50),
  /** Timbre fiscal (usually 1.000), or null when the invoice has none. */
  stamp: MoneyString.nullish(),
  /** Withholding: on a purchase we withhold it; on a sale the customer withholds it. */
  rsCode: z.string().nullish(),
  /** The TTC printed on the invoice, to absorb a rounding difference of a few millimes. */
  totalTtc: MoneyString.nullish(),
});
export type QuickEntryInput = z.infer<typeof QuickEntryInputSchema>;

export type QuickEntryErrorCode =
  | 'LINE_AMOUNT'
  | 'RATE_NOT_FOUND'
  | 'RS_NOT_A_WITHHOLDING'
  | 'MISSING_SYSTEM_ACCOUNT'
  | 'ROUNDING_TOO_LARGE';

export class QuickEntryError extends Error {
  constructor(
    readonly code: QuickEntryErrorCode,
    message: string,
    readonly details: Record<string, string | number> = {},
  ) {
    super(message);
    this.name = 'QuickEntryError';
  }
}

export interface QuickEntryContext {
  rates: readonly TaxRate[];
  /** Account id for each application role (CLIENTS, TVA_COLLECTED…). */
  system: Partial<Record<SystemAccountRole, string>>;
  /** Account code by id, to tell fixed-asset purchases (class 2) apart. */
  accountCode: (id: string) => string | undefined;
}

export interface BuiltLine {
  accountId: string;
  debit: string | null;
  credit: string | null;
  label: string | null;
  partnerId: string | null;
  taxCode: string | null;
  taxBase: string | null;
  /** What the line is, for the preview. */
  role: 'partner' | 'amount' | 'tax' | 'stamp' | 'withholding' | 'rounding';
}

export interface BuiltEntry {
  journalCode: 'VT' | 'AC';
  label: string;
  lines: BuiltLine[];
  totals: {
    ht: string;
    taxes: { code: string; label: string; base: string; amount: string }[];
    tva: string;
    stamp: string;
    ttc: string;
    withholding: string;
    net: string;
    rounding: string;
  };
}

/** Each tax rate may round by half a millime per line: tolerate up to 5 millimes per rate. */
const ROUNDING_PER_RATE = Money.fromString('0.005');

export function buildQuickEntry(input: QuickEntryInput, ctx: QuickEntryContext): BuiltEntry {
  const sale = input.kind === 'sale';
  const need = (role: SystemAccountRole) => {
    const id = ctx.system[role];
    if (!id) {
      throw new QuickEntryError(
        'MISSING_SYSTEM_ACCOUNT',
        `Compte de l’application manquant : ${role}`,
        { role },
      );
    }
    return id;
  };
  const rate = (code: string) => {
    try {
      return rateFor(ctx.rates, code, input.date);
    } catch (e) {
      if (e instanceof TaxError) throw new QuickEntryError('RATE_NOT_FOUND', e.message, { code });
      throw e;
    }
  };

  const partnerLabel = input.partnerName?.trim() ? ` ${input.partnerName.trim()}` : '';
  const label = `${sale ? 'Facture' : 'Facture fournisseur'} ${input.reference}${partnerLabel}`;
  const partnerId = input.partnerId ?? null;
  const lines: BuiltLine[] = [];
  const amountSide = (m: Money) =>
    sale ? { debit: null, credit: m.toString() } : { debit: m.toString(), credit: null };
  const partnerSide = (m: Money) =>
    sale ? { debit: m.toString(), credit: null } : { debit: null, credit: m.toString() };

  // 1. Revenue or expense lines (HT), each keeping its tax code and base for the TVA return.
  const bases = new Map<string, { base: Money; fixedAssets: Money }>();
  input.lines.forEach((l, i) => {
    const ht = Money.fromString(l.ht);
    if (!ht.isPositive()) {
      throw new QuickEntryError('LINE_AMOUNT', `Ligne ${i + 1} : saisissez un montant HT`, {
        line: i,
      });
    }
    if (rate(l.taxCode).kind !== 'TVA') {
      throw new QuickEntryError(
        'RATE_NOT_FOUND',
        `Ligne ${i + 1} : ${l.taxCode} n’est pas un taux de TVA`,
        {
          code: l.taxCode,
        },
      );
    }
    lines.push({
      accountId: l.accountId,
      ...amountSide(ht),
      label: l.label?.trim() || null,
      partnerId: null,
      taxCode: l.taxCode,
      taxBase: ht.toString(),
      role: 'amount',
    });
    const acc = bases.get(l.taxCode) ?? { base: Money.zero(), fixedAssets: Money.zero() };
    acc.base = acc.base.add(ht);
    if (!sale && ctx.accountCode(l.accountId)?.startsWith('2'))
      acc.fixedAssets = acc.fixedAssets.add(ht);
    bases.set(l.taxCode, acc);
  });

  // 2. One TVA line per rate, computed on the rate's total base (rounded once).
  const taxes: BuiltEntry['totals']['taxes'] = [];
  let tva = Money.zero();
  for (const [code, { base, fixedAssets }] of bases) {
    const r = rate(code);
    const amount = computeTax(base, r.rateBp);
    taxes.push({ code, label: r.label, base: base.toString(), amount: amount.toString() });
    tva = tva.add(amount);
    if (amount.isZero()) continue;
    if (sale) {
      lines.push(taxLine(need('TVA_COLLECTED'), amountSide(amount), code, base));
    } else {
      // Purchases of fixed assets (class 2) recover TVA on their own account.
      const onAssets = fixedAssets.isZero() ? Money.zero() : computeTax(fixedAssets, r.rateBp);
      const onOther = amount.sub(onAssets);
      if (onAssets.isPositive()) {
        lines.push(
          taxLine(need('TVA_DEDUCTIBLE_FIXED_ASSETS'), amountSide(onAssets), code, fixedAssets),
        );
      }
      if (onOther.isPositive()) {
        lines.push(
          taxLine(need('TVA_DEDUCTIBLE'), amountSide(onOther), code, base.sub(fixedAssets)),
        );
      }
    }
  }

  // 3. Timbre fiscal: collected on a sale, an expense on a purchase.
  const stamp = input.stamp ? Money.fromString(input.stamp) : Money.zero();
  if (stamp.isPositive()) {
    lines.push({
      accountId: need(sale ? 'STAMP_DUTY_COLLECTED' : 'STAMP_DUTY_EXPENSE'),
      ...amountSide(stamp),
      label: 'Timbre fiscal',
      partnerId: null,
      taxCode: null,
      taxBase: null,
      role: 'stamp',
    });
  }

  const ht = Money.sum([...bases.values()].map((b) => b.base));
  const computedTtc = ht.add(tva).add(stamp);

  // 4. Rounding: the invoice's printed TTC wins when it is within tolerance.
  let rounding = Money.zero();
  if (input.totalTtc) {
    const diff = Money.fromString(input.totalTtc).sub(computedTtc);
    const taxedRates = Math.max(
      1,
      taxes.filter((t) => !Money.fromString(t.amount).isZero()).length,
    );
    const tolerance = Money.fromMillimes(ROUNDING_PER_RATE.millimes * BigInt(taxedRates));
    if (diff.abs().compare(tolerance) > 0) {
      throw new QuickEntryError(
        'ROUNDING_TOO_LARGE',
        `Le total TTC saisi diffère de ${diff.abs().format()} du total calculé : vérifiez les montants`,
        { difference: diff.toString() },
      );
    }
    rounding = diff;
    if (!diff.isZero()) {
      // A higher printed total is an extra revenue (sale) or charge (purchase), and vice versa.
      lines.push({
        accountId: need('ROUNDING'),
        ...(diff.isPositive() ? amountSide(diff) : partnerSide(diff.abs())),
        label: 'Écart d’arrondi',
        partnerId: null,
        taxCode: null,
        taxBase: null,
        role: 'rounding',
      });
    }
  }
  const ttc = computedTtc.add(rounding);

  // 5. Withholding on the TTC excluding the timbre.
  let withholding = Money.zero();
  if (input.rsCode) {
    const r = rate(input.rsCode);
    if (r.kind !== 'RS') {
      throw new QuickEntryError(
        'RS_NOT_A_WITHHOLDING',
        `${input.rsCode} n’est pas une retenue à la source`,
      );
    }
    withholding = computeTax(r.base === 'TTC' ? ttc.sub(stamp) : ht, r.rateBp);
    if (withholding.isPositive()) {
      lines.push({
        accountId: need(sale ? 'RS_RECEIVABLE' : 'RS_PAYABLE'),
        ...partnerSide(withholding),
        label: `Retenue à la source ${(r.rateBp / 100).toLocaleString('fr-FR')} %`,
        partnerId,
        taxCode: input.rsCode,
        taxBase: (r.base === 'TTC' ? ttc.sub(stamp) : ht).toString(),
        role: 'withholding',
      });
    }
  }

  // 6. The customer or supplier: what is actually due after the withholding. First line.
  const net = ttc.sub(withholding);
  lines.unshift({
    accountId: need(sale ? 'CLIENTS' : 'SUPPLIERS'),
    ...partnerSide(net),
    label: input.partnerName?.trim() || null,
    partnerId,
    taxCode: null,
    taxBase: null,
    role: 'partner',
  });

  return {
    journalCode: sale ? 'VT' : 'AC',
    label,
    lines,
    totals: {
      ht: ht.toString(),
      taxes,
      tva: tva.toString(),
      stamp: stamp.toString(),
      ttc: ttc.toString(),
      withholding: withholding.toString(),
      net: net.toString(),
      rounding: rounding.toString(),
    },
  };
}

function taxLine(
  accountId: string,
  side: { debit: string | null; credit: string | null },
  code: string,
  base: Money,
): BuiltLine {
  return {
    accountId,
    ...side,
    label: null,
    partnerId: null,
    taxCode: code,
    taxBase: base.toString(),
    role: 'tax',
  };
}
