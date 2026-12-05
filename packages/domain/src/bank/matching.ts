import { Money } from '../money.js';
import type { EntryInput } from '../schemas/entries.js';
import type { SystemAccountRole } from '../systemAccounts.js';
import { computeTax } from '../tax.js';

/**
 * Bank matching (rapprochement): suggestions for a bank operation, and the bank entries
 * (journal BQ) that book it. All entries are in dinars; a foreign-currency operation is
 * booked at the dinar value the user confirms, and any difference with the invoice settled
 * is an exchange gain or loss.
 */

/** A posted, not yet settled customer or supplier line. */
export interface OpenItem {
  lineId: string;
  entryId: string;
  entryNumber: string;
  date: string;
  label: string;
  partnerId: string | null;
  partnerName: string | null;
  /** receivable: a customer owes us (debit 411); payable: we owe a supplier (credit 401). */
  kind: 'receivable' | 'payable';
  /** Amount still open, positive. */
  amount: string;
}

export interface BankLineForMatching {
  id: string;
  date: string;
  label: string;
  /** Signed, in the account's currency (positive = money in). */
  amount: string;
  currency: string;
}

export interface Suggestion {
  item: OpenItem;
  score: number;
  /** Why it was proposed, for the screen. */
  reasons: ('AMOUNT' | 'AMOUNT_APPROX' | 'NAME' | 'DATE')[];
}

const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);
const STOP = new Set([
  'SARL',
  'SUARL',
  'STE',
  'SOCIETE',
  'STÉ',
  'SOCIÉTÉ',
  'SA',
  'ETS',
  'LES',
  'DES',
  'ET',
  'DE',
  'DU',
  'LA',
  'LE',
]);
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ');

/** Does the bank label mention the partner (a distinctive word of its name)? */
export function labelMentions(label: string, partnerName: string | null): boolean {
  if (!partnerName) return false;
  const words = norm(label).split(/\s+/);
  return norm(partnerName)
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP.has(w))
    .some((w) => words.includes(w));
}

/**
 * Largest exchange difference booked on a settlement or a transfer, in basis points of the dinar
 * value settled: rates move a little between invoice and payment, but a bigger gap means a
 * partial payment, a wrong rate or the wrong invoice, not an exchange result.
 */
export const MAX_EXCHANGE_BP = 500;

function checkExchange(diff: Money, base: Money) {
  const limit = base.percentOf(MAX_EXCHANGE_BP);
  if (diff.abs().compare(limit) > 0) {
    throw new MatchingError(
      'EXCHANGE_TOO_LARGE',
      `L’écart de change (${diff.abs().format()}) dépasse ${MAX_EXCHANGE_BP / 100} % de ${base.format()} : vérifiez le cours, le montant ou les factures choisies`,
    );
  }
}

/**
 * Ranks the open items a bank operation may settle. Money in looks at customer invoices,
 * money out at supplier invoices; invoices dated up to 10 days after the operation and up to
 * 6 months before it. Dinar accounts need the exact amount; for a foreign currency, the
 * dinar value at `rate` must be within 3 % of the invoice (rates move between the two dates).
 */
export function suggestMatches(
  line: BankLineForMatching,
  items: OpenItem[],
  rate: string | null = null,
  limit = 5,
): Suggestion[] {
  const amount = Money.fromString(line.amount);
  const kind = amount.isNegative() ? 'payable' : 'receivable';
  const foreign = line.currency !== 'TND';
  // Without a rate, a foreign operation is compared on partner name and date only.
  const target = foreign
    ? rate
      ? Money.fromString(toTnd(line.amount, rate))
      : null
    : amount.abs();

  const out: Suggestion[] = [];
  for (const item of items) {
    if (item.kind !== kind) continue;
    const gap = days(line.date, item.date);
    if (gap < -10 || gap > 183) continue;
    const reasons: Suggestion['reasons'] = [];
    let score = 0;
    const open = Money.fromString(item.amount);
    if (target && open.equals(target)) {
      reasons.push('AMOUNT');
      score += 100;
    } else if (target && foreign && open.sub(target).abs().millimes * 100n <= open.millimes * 3n) {
      reasons.push('AMOUNT_APPROX');
      score += 70;
    }
    const named = labelMentions(line.label, item.partnerName);
    if (named) {
      reasons.push('NAME');
      score += 50;
    }
    // With a known amount, an item must match on amount or name to be proposed.
    if (target && reasons.length === 0) continue;
    if (Math.abs(gap) <= 10) reasons.push('DATE');
    score += Math.max(0, 30 - Math.floor(Math.abs(gap) / 3));
    out.push({ item, score, reasons });
  }
  return out
    .sort((a, b) => b.score - a.score || a.item.date.localeCompare(b.item.date))
    .slice(0, limit);
}

type Roles = Partial<Record<SystemAccountRole, string>>;
type Line = EntryInput['lines'][number];
const line = (
  accountId: string,
  side: 'debit' | 'credit',
  m: Money,
  extra: Partial<Line> = {},
): Line => ({
  accountId,
  debit: side === 'debit' ? m.toString() : null,
  credit: side === 'credit' ? m.toString() : null,
  ...extra,
});

export class MatchingError extends Error {
  constructor(
    readonly code:
      | 'MISSING_SYSTEM_ACCOUNT'
      | 'WRONG_SIDE'
      | 'AMOUNT_MISMATCH'
      | 'NOTHING_SELECTED'
      | 'EXCHANGE_TOO_LARGE',
    message: string,
  ) {
    super(message);
    this.name = 'MatchingError';
  }
}
const need = (roles: Roles, role: SystemAccountRole) => {
  const id = roles[role];
  if (!id)
    throw new MatchingError('MISSING_SYSTEM_ACCOUNT', `Compte de l’application manquant : ${role}`);
  return id;
};

/**
 * Settles open items with a bank operation. `tnd` is the dinar amount booked on the bank
 * account (the operation itself for a dinar account). On a dinar account the amounts must
 * be equal; on a foreign account the difference is an exchange gain or loss.
 */
export function paymentLines(args: {
  bankLedgerId: string;
  amount: string;
  currency: string;
  tnd: string;
  items: OpenItem[];
  roles: Roles;
}): { lines: Line[]; exchange: string } {
  const { items, roles } = args;
  if (items.length === 0)
    throw new MatchingError('NOTHING_SELECTED', 'Choisissez la facture réglée');
  const incoming = !Money.fromString(args.amount).isNegative();
  if (items.some((i) => i.kind !== (incoming ? 'receivable' : 'payable'))) {
    throw new MatchingError(
      'WRONG_SIDE',
      incoming
        ? 'Un encaissement règle une facture client'
        : 'Un paiement règle une facture fournisseur',
    );
  }
  const tnd = Money.fromString(args.tnd).abs();
  const settled = Money.sum(items.map((i) => Money.fromString(i.amount)));
  const diff = tnd.sub(settled); // > 0: more dinars than invoiced
  if (args.currency === 'TND' && !diff.isZero()) {
    throw new MatchingError(
      'AMOUNT_MISMATCH',
      `Le montant de l’opération (${tnd.format()}) diffère des factures choisies (${settled.format()})`,
    );
  }
  checkExchange(diff, settled);
  const partnerAccount = need(roles, incoming ? 'CLIENTS' : 'SUPPLIERS');
  const lines: Line[] = [line(args.bankLedgerId, incoming ? 'debit' : 'credit', tnd)];
  for (const i of items) {
    lines.push(
      line(partnerAccount, incoming ? 'credit' : 'debit', Money.fromString(i.amount), {
        partnerId: i.partnerId,
        label: `${i.entryNumber} ${i.partnerName ?? ''}`.trim(),
      }),
    );
  }
  if (!diff.isZero()) {
    // Receipt: extra dinars are a gain. Payment: paying more dinars than the invoice is a loss.
    const gain = incoming ? diff.isPositive() : diff.isNegative();
    lines.push(
      line(
        need(roles, gain ? 'EXCHANGE_GAIN' : 'EXCHANGE_LOSS'),
        gain ? 'credit' : 'debit',
        diff.abs(),
        {
          label: gain ? 'Gain de change' : 'Perte de change',
        },
      ),
    );
  }
  return { lines, exchange: diff.toString() };
}

/**
 * Books a bank operation on another account (bank fees, a tax, a transfer through 58…),
 * optionally splitting VAT out of the amount (fees invoiced TTC).
 */
export function assignmentLines(args: {
  bankLedgerId: string;
  amount: string;
  tnd: string;
  accountId: string;
  label: string;
  vat?: { code: string; rateBp: number } | null;
  roles: Roles;
}): Line[] {
  const incoming = !Money.fromString(args.amount).isNegative();
  const ttc = Money.fromString(args.tnd).abs();
  const bank = line(args.bankLedgerId, incoming ? 'debit' : 'credit', ttc, { label: args.label });
  const side = incoming ? 'credit' : 'debit';
  if (!args.vat || args.vat.rateBp === 0) {
    return [bank, line(args.accountId, side, ttc, { label: args.label })];
  }
  // HT such that HT + TVA(HT) = TTC, to the millime.
  let ht = Money.fromMillimes(
    (ttc.millimes * 10000n + BigInt(10000 + args.vat.rateBp) / 2n) /
      BigInt(10000 + args.vat.rateBp),
  );
  if (!ht.add(computeTax(ht, args.vat.rateBp)).equals(ttc))
    ht = ttc.sub(computeTax(ht, args.vat.rateBp));
  const tva = ttc.sub(ht);
  return [
    bank,
    line(args.accountId, side, ht, {
      label: args.label,
      taxCode: args.vat.code,
      taxBase: ht.toString(),
    }),
    line(need(args.roles, incoming ? 'TVA_COLLECTED' : 'TVA_DEDUCTIBLE'), side, tva, {
      taxCode: args.vat.code,
      taxBase: ht.toString(),
    }),
  ];
}

/**
 * A transfer between two of the company's bank accounts (an FX sale: USD out, TND in).
 * Each side is booked at its dinar value; the difference is an exchange gain or loss.
 */
export function transferLines(args: {
  from: { ledgerId: string; tnd: string };
  to: { ledgerId: string; tnd: string };
  label: string;
  roles: Roles;
}): Line[] {
  const out = Money.fromString(args.from.tnd).abs();
  const inn = Money.fromString(args.to.tnd).abs();
  const lines = [
    line(args.to.ledgerId, 'debit', inn, { label: args.label }),
    line(args.from.ledgerId, 'credit', out, { label: args.label }),
  ];
  const diff = inn.sub(out);
  checkExchange(diff, out);
  if (!diff.isZero()) {
    const gain = diff.isPositive();
    lines.push(
      line(
        need(args.roles, gain ? 'EXCHANGE_GAIN' : 'EXCHANGE_LOSS'),
        gain ? 'credit' : 'debit',
        diff.abs(),
        {
          label: gain ? 'Gain de change' : 'Perte de change',
        },
      ),
    );
  }
  return lines;
}

/** Dinar value of a foreign amount at `rate` (TND per unit), to the millime. */
export function toTnd(amount: string, rate: string): string {
  const units = Money.fromString(amount).abs().millimes; // amount × 1000
  const r = BigInt(Math.round(Number(rate) * 1_000_000)); // rate × 1e6
  const product = units * r; // × 1e9
  const millimes = (product + 500_000n) / 1_000_000n;
  return Money.fromMillimes(millimes).toString();
}

/** Rate implied by two amounts (TND per unit), 6 decimals. */
export function impliedRate(foreign: string, tnd: string): string {
  const f = Number(Money.fromString(foreign).abs().toString());
  const t = Number(Money.fromString(tnd).abs().toString());
  return (t / f).toFixed(6);
}
