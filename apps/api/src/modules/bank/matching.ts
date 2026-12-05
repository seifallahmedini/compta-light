import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  assignmentLines,
  impliedRate,
  MatchingError,
  Money,
  paymentLines,
  rateFor,
  suggestMatches,
  toTnd,
  transferLines,
  type EntryInput,
  type OpenItem,
  type SystemAccountRole,
} from '@compta/domain';
import {
  accounts,
  bankAccounts,
  bankLines,
  entryLines,
  journalEntries,
  journals,
  letteringLines,
  letterings,
  partners,
  taxRates,
} from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { AppError, conflict, notFound } from '../../errors.js';
import { accountsRepo } from '../accounts/repo.js';
import { assertWritableDate, isWritableDate, postEntry } from '../entries/posting.js';
import { entriesRepo } from '../entries/repo.js';
import { checkDraft } from '../entries/routes.js';

type Ids = { tenantId: string; userId: string };
const reversal = alias(journalEntries, 'reversal');

async function roles(tx: Tx) {
  return Object.fromEntries(
    (await accountsRepo(tx).listSystemAccounts()).map((s) => [s.role, s.accountId]),
  ) as Partial<Record<SystemAccountRole, string>>;
}

/**
 * The bank line with its account, refusing lines already handled when `mustBeOpen`. The row is
 * locked until the transaction ends: a second click (or a second user) on the same operation
 * waits, then sees it handled, instead of booking it twice.
 */
async function loadLine(tx: Tx, id: string, mustBeOpen = true, lock = true) {
  const query = tx
    .select({ line: bankLines, account: bankAccounts })
    .from(bankLines)
    .innerJoin(bankAccounts, eq(bankAccounts.id, bankLines.bankAccountId))
    .where(eq(bankLines.id, id));
  const [row] = lock ? await query.for('update', { of: bankLines }) : await query;
  if (!row) throw notFound('Opération bancaire');
  if (mustBeOpen && row.line.status !== 'unmatched') {
    throw conflict('BANK_LINE_DONE', 'Cette opération est déjà rapprochée ou ignorée');
  }
  return row;
}

/**
 * Customer and supplier lines still open: posted, on a 411/401 account (or their
 * sub-accounts), not lettered, and not part of a reversed entry or a reversal.
 */
export async function openItems(tx: Tx, only?: string[]): Promise<OpenItem[]> {
  const r = await roles(tx);
  const codes = await tx
    .select({ id: accounts.id, code: accounts.code })
    .from(accounts)
    .where(
      inArray(
        accounts.id,
        [r.CLIENTS, r.SUPPLIERS].filter((x): x is string => Boolean(x)),
      ),
    );
  const clientCode = codes.find((c) => c.id === r.CLIENTS)?.code.slice(0, 3) ?? '411';
  const supplierCode = codes.find((c) => c.id === r.SUPPLIERS)?.code.slice(0, 3) ?? '401';
  const rows = await tx
    .select({
      lineId: entryLines.id,
      entryId: journalEntries.id,
      entryNumber: journalEntries.number,
      date: journalEntries.entryDate,
      label: journalEntries.label,
      partnerId: entryLines.partnerId,
      partnerName: partners.name,
      code: accounts.code,
      debit: entryLines.debit,
      credit: entryLines.credit,
    })
    .from(entryLines)
    .innerJoin(journalEntries, eq(journalEntries.id, entryLines.entryId))
    .innerJoin(accounts, eq(accounts.id, entryLines.accountId))
    .leftJoin(partners, eq(partners.id, entryLines.partnerId))
    .where(
      and(
        eq(journalEntries.status, 'posted'),
        isNull(journalEntries.reversesEntryId),
        notExists(
          tx
            .select({ x: reversal.id })
            .from(reversal)
            .where(eq(reversal.reversesEntryId, journalEntries.id)),
        ),
        notExists(
          tx
            .select({ x: letteringLines.entryLineId })
            .from(letteringLines)
            .where(eq(letteringLines.entryLineId, entryLines.id)),
        ),
        sql`((${accounts.code} like ${clientCode + '%'} and ${entryLines.debit} > 0) or (${accounts.code} like ${supplierCode + '%'} and ${entryLines.credit} > 0))`,
        only ? inArray(entryLines.id, only) : undefined,
      ),
    )
    .orderBy(desc(journalEntries.entryDate))
    .limit(500);
  return rows.map((x) => {
    const receivable = x.code.startsWith(clientCode);
    return {
      lineId: x.lineId,
      entryId: x.entryId,
      entryNumber: x.entryNumber ?? '',
      date: x.date,
      label: x.label,
      partnerId: x.partnerId,
      partnerName: x.partnerName,
      kind: receivable ? 'receivable' : 'payable',
      amount: Money.fromString(receivable ? x.debit : x.credit).toString(),
    };
  });
}

/** Last rate used for a currency, to prefill the next one. */
async function lastRate(tx: Tx, currency: string) {
  const [row] = await tx
    .select({ rate: bankLines.rate })
    .from(bankLines)
    .innerJoin(bankAccounts, eq(bankAccounts.id, bankLines.bankAccountId))
    .where(and(eq(bankAccounts.currency, currency), isNotNull(bankLines.rate)))
    .orderBy(desc(bankLines.date))
    .limit(1);
  return row?.rate ? Number(row.rate).toFixed(6).replace(/0+$/, '').replace(/\.$/, '') : null;
}

export async function suggestionsFor(tx: Tx, lineId: string, rate: string | null) {
  const { line, account } = await loadLine(tx, lineId, false, false);
  const foreign = account.currency !== 'TND';
  const hint = foreign ? (rate ?? (await lastRate(tx, account.currency))) : null;
  const items = await openItems(tx);
  const sameSide = items.filter(
    (i) => i.kind === (Money.fromString(line.amount).isNegative() ? 'payable' : 'receivable'),
  );
  const suggestions = suggestMatches(
    {
      id: line.id,
      date: line.date,
      label: line.label,
      amount: line.amount,
      currency: account.currency,
    },
    items,
    hint,
  );
  // The other side of a transfer: an opposite operation on another account, within 5 days.
  const transfers = await tx
    .select({
      id: bankLines.id,
      date: bankLines.date,
      label: bankLines.label,
      amount: bankLines.amount,
      accountName: bankAccounts.name,
      currency: bankAccounts.currency,
    })
    .from(bankLines)
    .innerJoin(bankAccounts, eq(bankAccounts.id, bankLines.bankAccountId))
    .where(
      and(
        ne(bankLines.bankAccountId, account.id),
        eq(bankLines.status, 'unmatched'),
        sql`abs(${bankLines.date} - ${line.date}::date) <= 5`,
        Money.fromString(line.amount).isNegative()
          ? sql`${bankLines.amount} > 0`
          : sql`${bankLines.amount} < 0`,
      ),
    )
    .limit(10);
  return {
    line: { ...line, currency: account.currency, accountName: account.name },
    rateHint: hint,
    suggestions,
    openItems: sameSide,
    transfers,
  };
}

async function bankJournal(tx: Tx) {
  const [j] = await tx.select().from(journals).where(eq(journals.code, 'BQ'));
  if (!j) throw notFound('Journal BQ');
  return j.id;
}

/** Creates and posts the BQ entry, returning its id. */
async function post(tx: Tx, ids: Ids, date: string, label: string, lines: EntryInput['lines']) {
  await assertWritableDate(tx, date);
  const entry: EntryInput = {
    journalId: await bankJournal(tx),
    date,
    label: label.slice(0, 200),
    lines,
  };
  await checkDraft(tx, entry);
  const id = await entriesRepo(tx).createDraft(ids.tenantId, ids.userId, entry, {
    sourceType: 'bank',
  });
  await postEntry(tx, id, ids.userId);
  return id;
}

/** Dinar value of a line: itself for a dinar account; from the rate (or a given amount) otherwise. */
function dinars(
  amount: string,
  currency: string,
  choice: { rate?: string | null; tnd?: string | null },
) {
  if (currency === 'TND') return { tnd: Money.fromString(amount).abs().toString(), rate: null };
  if (choice.tnd)
    return {
      tnd: Money.fromString(choice.tnd).abs().toString(),
      rate: impliedRate(amount, choice.tnd),
    };
  if (choice.rate && Number(choice.rate) > 0)
    return { tnd: toTnd(amount, choice.rate), rate: Number(choice.rate).toFixed(6) };
  throw new AppError(
    400,
    'RATE_REQUIRED',
    'Indiquez le cours (dinars pour 1 unité) ou le montant en dinars',
  );
}

const asApp = (e: unknown) =>
  e instanceof MatchingError ? new AppError(422, e.code, e.message) : e;

async function markMatched(
  tx: Tx,
  lineIds: string[],
  entryId: string,
  values: { tnd: string; rate: string | null }[],
) {
  for (const [i, id] of lineIds.entries()) {
    const done = await tx
      .update(bankLines)
      .set({ status: 'matched', entryId, amountTnd: values[i]!.tnd, rate: values[i]!.rate })
      .where(and(eq(bankLines.id, id), eq(bankLines.status, 'unmatched')))
      .returning({ id: bankLines.id });
    if (!done.length) {
      throw conflict('BANK_LINE_DONE', 'Cette opération est déjà rapprochée ou ignorée');
    }
  }
}

/** Settles customer or supplier invoices with a bank operation, and letters them. */
export async function matchLine(
  tx: Tx,
  ids: Ids,
  lineId: string,
  body: { itemLineIds: string[]; rate?: string | null; tnd?: string | null },
) {
  const { line, account } = await loadLine(tx, lineId);
  const items = await openItems(tx, body.itemLineIds);
  if (items.length !== body.itemLineIds.length) {
    throw conflict('ITEM_NOT_OPEN', 'Une des factures choisies est déjà réglée');
  }
  const value = dinars(line.amount, account.currency, body);
  let built;
  try {
    built = paymentLines({
      bankLedgerId: account.accountId,
      amount: line.amount,
      currency: account.currency,
      tnd: value.tnd,
      items,
      roles: await roles(tx),
    });
  } catch (e) {
    throw asApp(e);
  }
  const incoming = !Money.fromString(line.amount).isNegative();
  const names = [...new Set(items.map((i) => i.partnerName).filter(Boolean))].join(', ');
  const label = `${incoming ? 'Encaissement' : 'Règlement'} ${items.map((i) => i.entryNumber).join(', ')}${names ? ` ${names}` : ''}`;
  const entryId = await post(tx, ids, line.date, label, built.lines);

  // Letter each invoice line with the matching partner line of the payment.
  const paymentLinesRows = await tx
    .select({ id: entryLines.id, position: entryLines.position })
    .from(entryLines)
    .where(eq(entryLines.entryId, entryId));
  const [lettering] = await tx
    .insert(letterings)
    .values({ tenantId: ids.tenantId, createdBy: ids.userId })
    .returning({ id: letterings.id });
  const partnerPositions = new Set(items.map((_, i) => i + 1));
  await tx.insert(letteringLines).values([
    ...items.map((i) => ({
      letteringId: lettering!.id,
      tenantId: ids.tenantId,
      entryLineId: i.lineId,
    })),
    ...paymentLinesRows
      .filter((r) => partnerPositions.has(r.position))
      .map((r) => ({ letteringId: lettering!.id, tenantId: ids.tenantId, entryLineId: r.id })),
  ]);
  await markMatched(tx, [line.id], entryId, [value]);
  return { entryId, exchange: built.exchange };
}

/** Books a bank operation on any account (fees, taxes, transfer account…), with optional VAT. */
export async function assignLine(
  tx: Tx,
  ids: Ids,
  lineId: string,
  body: {
    accountId: string;
    label?: string | null;
    vatCode?: string | null;
    rate?: string | null;
    tnd?: string | null;
  },
) {
  const { line, account } = await loadLine(tx, lineId);
  const [target] = await tx.select().from(accounts).where(eq(accounts.id, body.accountId));
  if (!target || !target.isPostable || target.archivedAt) {
    throw new AppError(400, 'ACCOUNT_NOT_POSTABLE', 'Choisissez un compte imputable et actif');
  }
  if (target.id === account.accountId) {
    throw new AppError(400, 'SAME_ACCOUNT', 'Choisissez un autre compte que celui de la banque');
  }
  let vat = null;
  if (body.vatCode) {
    const rate = rateFor(await tx.select().from(taxRates), body.vatCode, line.date);
    vat = { code: rate.code, rateBp: rate.rateBp };
  }
  const value = dinars(line.amount, account.currency, body);
  const label = (body.label?.trim() || line.label).slice(0, 200);
  let lines;
  try {
    lines = assignmentLines({
      bankLedgerId: account.accountId,
      amount: line.amount,
      tnd: value.tnd,
      accountId: target.id,
      label,
      vat,
      roles: await roles(tx),
    });
  } catch (e) {
    throw asApp(e);
  }
  const entryId = await post(tx, ids, line.date, label, lines);
  await markMatched(tx, [line.id], entryId, [value]);
  return { entryId };
}

/**
 * Pairs two operations of the company's own accounts (money out of one, into the other).
 * When one side is in dinars, the other side's rate follows from the two amounts.
 */
export async function transferLines_(
  tx: Tx,
  ids: Ids,
  lineId: string,
  body: { otherLineId: string; rate?: string | null },
) {
  // Lock both lines in a fixed order, so two opposite pairings can't deadlock.
  const [first, second] = [lineId, body.otherLineId].sort();
  const locked = new Map([
    [first!, await loadLine(tx, first!)],
    [second!, await loadLine(tx, second!)],
  ]);
  const a = locked.get(lineId)!;
  const b = locked.get(body.otherLineId)!;
  if (a.account.id === b.account.id)
    throw new AppError(400, 'SAME_ACCOUNT', 'Choisissez une opération d’un autre compte');
  const aOut = Money.fromString(a.line.amount).isNegative();
  if (aOut === Money.fromString(b.line.amount).isNegative()) {
    throw new AppError(400, 'WRONG_SIDE', 'Un virement sort d’un compte et entre sur l’autre');
  }
  const [from, to] = aOut ? [a, b] : [b, a];
  const [cf, ct] = [from.account.currency, to.account.currency];
  if (
    cf === ct &&
    !Money.fromString(from.line.amount).abs().equals(Money.fromString(to.line.amount).abs())
  ) {
    throw new AppError(
      400,
      'AMOUNT_MISMATCH',
      'Les deux opérations n’ont pas le même montant : un virement entre deux comptes de même devise sort et entre à l’identique',
    );
  }
  if (cf !== 'TND' && ct !== 'TND' && cf !== ct) {
    throw new AppError(
      400,
      'CROSS_CURRENCY',
      `Un virement ${cf} → ${ct} n’est pas pris en charge : passez par le compte en dinars`,
    );
  }
  const value = (x: typeof a, other: typeof a) =>
    x.account.currency === 'TND'
      ? { tnd: Money.fromString(x.line.amount).abs().toString(), rate: null }
      : other.account.currency === 'TND'
        ? {
            tnd: Money.fromString(other.line.amount).abs().toString(),
            rate: impliedRate(x.line.amount, other.line.amount),
          }
        : dinars(x.line.amount, x.account.currency, { rate: body.rate });
  const fromValue = value(from, to);
  const toValue = value(to, from);
  const label = `Virement ${from.account.name} vers ${to.account.name}`;
  let lines;
  try {
    lines = transferLines({
      from: { ledgerId: from.account.accountId, tnd: fromValue.tnd },
      to: { ledgerId: to.account.accountId, tnd: toValue.tnd },
      label,
      roles: await roles(tx),
    });
  } catch (e) {
    throw asApp(e);
  }
  const date = from.line.date > to.line.date ? from.line.date : to.line.date;
  const entryId = await post(tx, ids, date, label, lines);
  await markMatched(tx, [from.line.id, to.line.id], entryId, [fromValue, toValue]);
  return { entryId };
}

export async function ignoreLine(tx: Tx, lineId: string) {
  await loadLine(tx, lineId);
  await tx.update(bankLines).set({ status: 'ignored' }).where(eq(bankLines.id, lineId));
}

/**
 * Undoes a match: the bank entry is reversed (never deleted), its lettering removed, and
 * every bank line it settled becomes open again.
 */
export async function unmatchLine(tx: Tx, ids: Ids, lineId: string) {
  // A transfer's entry holds two lines: lock all lines of the entry in id order before anything
  // else, so undoing it from both sides at once waits instead of deadlocking.
  const [peek] = await tx
    .select({ entryId: bankLines.entryId })
    .from(bankLines)
    .where(eq(bankLines.id, lineId));
  if (peek?.entryId) {
    await tx
      .select({ id: bankLines.id })
      .from(bankLines)
      .where(eq(bankLines.entryId, peek.entryId))
      .orderBy(asc(bankLines.id))
      .for('update');
  }
  const { line } = await loadLine(tx, lineId, false);
  if (line.status === 'ignored') {
    await tx.update(bankLines).set({ status: 'unmatched' }).where(eq(bankLines.id, lineId));
    return { reversalId: null };
  }
  if (line.status !== 'matched' || !line.entryId)
    throw conflict('BANK_LINE_OPEN', 'Cette opération n’est pas rapprochée');
  const repo = entriesRepo(tx);
  const entry = await repo.get(line.entryId);
  if (!entry || entry.status !== 'posted') throw notFound('Écriture');

  // Lettering groups touching this entry's lines.
  const groups = await tx
    .select({ id: letteringLines.letteringId })
    .from(letteringLines)
    .innerJoin(entryLines, eq(entryLines.id, letteringLines.entryLineId))
    .where(eq(entryLines.entryId, entry.id));
  if (groups.length)
    await tx
      .delete(letterings)
      .where(inArray(letterings.id, [...new Set(groups.map((g) => g.id))]));

  if (entry.reversedById) {
    // Reversed already (before plain reversals of bank entries were refused): just reopen.
    await tx
      .update(bankLines)
      .set({ status: 'unmatched', entryId: null, amountTnd: null, rate: null })
      .where(eq(bankLines.entryId, entry.id));
    return { reversalId: entry.reversedById };
  }

  const reversalLines = entry.lines.map((l) => ({
    accountId: l.accountId,
    debit: l.credit,
    credit: l.debit,
    label: l.label,
    partnerId: l.partnerId,
    taxCode: l.taxCode,
    taxBase: l.taxBase,
  }));
  // Reverse on the entry's own date when it can still take entries, otherwise today (Tunis).
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(new Date());
  const date = (await isWritableDate(tx, entry.date)) ? entry.date : today;
  const reversalId = await repo.createDraft(
    ids.tenantId,
    ids.userId,
    {
      journalId: entry.journal.id,
      date,
      label: `Extourne de ${entry.number} : ${entry.label}`.slice(0, 200),
      lines: reversalLines,
    },
    { reversesEntryId: entry.id, sourceType: 'bank' },
  );
  await postEntry(tx, reversalId, ids.userId);
  await tx
    .update(bankLines)
    .set({ status: 'unmatched', entryId: null, amountTnd: null, rate: null })
    .where(eq(bankLines.entryId, entry.id));
  return { reversalId };
}

export { transferLines_ as transferBankLines };
