import { and, eq, inArray } from 'drizzle-orm';
import {
  amountInWords,
  buildQuickEntry,
  formatMf,
  invoiceViewFromQuick,
  invoiceViewFromTeif,
  missingMentions,
  Money,
  parseTeif,
  QuickEntryInputSchema,
  rateFor,
  type Entry,
  type InvoiceView,
  type SystemAccountRole,
  type TaxRate,
} from '@compta/domain';
import {
  accounts,
  imports,
  journalEntries,
  partners,
  taxRates,
  tenants,
} from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { accountsRepo } from '../accounts/repo.js';
import { entriesRepo } from './repo.js';

export type InvoiceViewSource = 'teif' | 'quick' | 'reduced';

const INVOICE_SOURCES = ['quick-sale', 'quick-purchase', 'teif'];

/**
 * The invoice behind an entry, for reading it again: the El Fatoora file as filed, the quick
 * entry as typed, or (for entries edited by hand or typed before the input was kept) a reduced
 * invoice read from the journal lines. Null when the entry is not an invoice or not visible.
 */
export async function entryInvoice(
  tx: Tx,
  id: string,
): Promise<{ view: InvoiceView; source: InvoiceViewSource } | null> {
  const [row] = await tx
    .select({
      sourceType: journalEntries.sourceType,
      sourceRef: journalEntries.sourceRef,
      sourceInput: journalEntries.sourceInput,
    })
    .from(journalEntries)
    .where(eq(journalEntries.id, id));
  if (!row?.sourceType || !INVOICE_SOURCES.includes(row.sourceType)) return null;

  if (row.sourceType === 'teif') {
    const [file] = await tx
      .select({ content: imports.content })
      .from(imports)
      .where(and(eq(imports.entryId, id), eq(imports.kind, 'teif')));
    if (file) {
      try {
        return {
          view: invoiceViewFromTeif(parseTeif(file.content.toString('utf8'))),
          source: 'teif',
        };
      } catch {
        // A file that no longer parses (parser changed): fall back to the journal lines.
      }
    }
  }

  const rates = (await tx.select().from(taxRates)) as TaxRate[];
  const system = Object.fromEntries(
    (await accountsRepo(tx).listSystemAccounts()).map((s) => [s.role, s.accountId]),
  ) as Partial<Record<SystemAccountRole, string>>;
  const [company] = await tx
    .select({ name: tenants.name, matriculeFiscal: tenants.matriculeFiscal })
    .from(tenants);
  if (!company) return null;

  const input = QuickEntryInputSchema.safeParse(row.sourceInput);
  if (row.sourceType !== 'teif' && input.success) {
    const view = await fromQuick(tx, input.data, rates, system, company);
    if (view) return { view, source: 'quick' };
  }

  const entry = await entriesRepo(tx).get(id);
  if (!entry) return null;
  const view = await reduced(tx, entry, row.sourceType === 'quick-sale', row.sourceRef, {
    rates,
    system,
    company,
  });
  return { view, source: 'reduced' };
}

type Company = { name: string; matriculeFiscal: string };
type Input = ReturnType<typeof QuickEntryInputSchema.parse>;

async function fromQuick(
  tx: Tx,
  input: Input,
  rates: TaxRate[],
  system: Partial<Record<SystemAccountRole, string>>,
  company: Company,
): Promise<InvoiceView | null> {
  const [partner] = input.partnerId
    ? await tx
        .select({
          name: partners.name,
          matriculeFiscal: partners.matriculeFiscal,
          address: partners.address,
        })
        .from(partners)
        .where(eq(partners.id, input.partnerId))
    : [];
  const ids = input.lines.map((l) => l.accountId);
  const rows = ids.length
    ? await tx
        .select({ id: accounts.id, code: accounts.code, label: accounts.label })
        .from(accounts)
        .where(inArray(accounts.id, ids))
    : [];
  const byId = new Map(rows.map((a) => [a.id, a]));
  try {
    const built = buildQuickEntry(
      { ...input, partnerName: input.partnerName || partner?.name || null },
      { rates, system, accountCode: (id) => byId.get(id)?.code },
    );
    return invoiceViewFromQuick(input, built, rates, {
      company,
      partner: partner ?? null,
      accountLabel: (id) => byId.get(id)?.label ?? null,
    });
  } catch {
    // The chart or the application accounts changed since: the journal lines still tell.
    return null;
  }
}

const amountOf = (l: Entry['lines'][number]) =>
  Money.fromString(l.debit ?? '0')
    .sub(Money.fromString(l.credit ?? '0'))
    .abs();

/** An invoice read back from its journal lines: one line per account and TVA rate. */
async function reduced(
  tx: Tx,
  entry: Entry,
  sale: boolean,
  reference: string | null,
  ctx: {
    rates: TaxRate[];
    system: Partial<Record<SystemAccountRole, string>>;
    company: Company;
  },
): Promise<InvoiceView> {
  const role = (...roles: SystemAccountRole[]) =>
    new Set(roles.map((r) => ctx.system[r]).filter(Boolean));
  const partnerAccounts = role('CLIENTS', 'SUPPLIERS');
  const tvaAccounts = role('TVA_COLLECTED', 'TVA_DEDUCTIBLE', 'TVA_DEDUCTIBLE_FIXED_ASSETS');
  const stampAccounts = role('STAMP_DUTY_COLLECTED', 'STAMP_DUTY_EXPENSE');
  const rsAccounts = role('RS_PAYABLE', 'RS_RECEIVABLE');
  const roundingAccounts = role('ROUNDING');
  const rateLabel = (code: string | null) => {
    if (!code) return null;
    try {
      return rateFor(ctx.rates, code, entry.date).label;
    } catch {
      return code;
    }
  };

  const partnerLine = entry.lines.find((l) => partnerAccounts.has(l.accountId));
  const sum = (set: Set<string | undefined>) =>
    Money.sum(entry.lines.filter((l) => set.has(l.accountId)).map(amountOf));
  const net = partnerLine ? amountOf(partnerLine) : Money.zero();
  const withholding = sum(rsAccounts);
  const stamp = sum(stampAccounts);
  const ttc = net.add(withholding);

  const taxes = entry.lines
    .filter((l) => tvaAccounts.has(l.accountId))
    .map((l) => ({
      label: rateLabel(l.taxCode) ?? l.accountLabel,
      base: l.taxBase ?? '0.000',
      amount: amountOf(l).toString(),
    }));
  const groups = new Map<string, { label: string; ht: Money; taxCode: string | null }>();
  for (const l of entry.lines) {
    if (
      l === partnerLine ||
      [partnerAccounts, tvaAccounts, stampAccounts, rsAccounts, roundingAccounts].some((s) =>
        s.has(l.accountId),
      )
    )
      continue;
    const key = `${l.accountId}|${l.taxCode ?? ''}`;
    const g = groups.get(key);
    if (g) g.ht = g.ht.add(amountOf(l));
    else groups.set(key, { label: l.accountLabel, ht: amountOf(l), taxCode: l.taxCode });
  }
  const lines = [...groups.values()].map((g) => ({
    label: g.label,
    quantity: null,
    unitPrice: null,
    ht: g.ht.toString(),
    taxLabel: rateLabel(g.taxCode),
  }));
  const totalHt = Money.sum([...groups.values()].map((g) => g.ht));

  const [partner] = partnerLine?.partnerId
    ? await tx
        .select({
          name: partners.name,
          matriculeFiscal: partners.matriculeFiscal,
          address: partners.address,
        })
        .from(partners)
        .where(eq(partners.id, partnerLine.partnerId))
    : [];
  const mf = (v: string | null) => (v && /^[0-9]{7}[A-Z]{3}[0-9]{3}$/.test(v) ? formatMf(v) : v);
  const company = { name: ctx.company.name, mf: mf(ctx.company.matriculeFiscal), address: null };
  const other = partner
    ? { name: partner.name, mf: mf(partner.matriculeFiscal), address: partner.address }
    : { name: partnerLine?.partnerName ?? partnerLine?.label ?? null, mf: null, address: null };
  const rsLine = entry.lines.find((l) => rsAccounts.has(l.accountId));

  const view = {
    source: 'reduced' as const,
    title: 'Facture',
    number: reference ?? entry.number ?? '',
    date: entry.date,
    seller: sale ? company : other,
    buyer: sale ? other : company,
    lines,
    taxes,
    otherTaxes: [],
    totalHt: totalHt.toString(),
    totalTva: Money.sum(taxes.map((x) => Money.fromString(x.amount))).toString(),
    stamp: stamp.toString(),
    totalTtc: ttc.toString(),
    withholding: withholding.isZero()
      ? null
      : { label: rsLine?.label ?? 'Retenue à la source', amount: withholding.toString() },
    net: net.toString(),
    amountInWords: amountInWords(ttc),
    ttnRef: null,
    cev: null,
    signed: false,
    signingTime: null,
  };
  return { ...view, missing: missingMentions(view) };
}
