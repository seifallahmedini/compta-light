import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { BankStatementError, Money, parseBiatStatement, type BankStatement } from '@compta/domain';
import {
  accounts,
  bankAccounts,
  bankLines,
  imports,
  journalEntries,
} from '../../db/schema/index.js';
import { recordAudit } from '../../audit.js';
import type { Tx } from '../../db/withTenant.js';
import { AppError, conflict, notFound } from '../../errors.js';
import { pdfTextItems } from './pdfText.js';

export const BANK_MAX_BYTES = 5 * 1024 * 1024;

export type BankReview = 'NEW_ACCOUNT' | 'GAP' | 'ALREADY_IMPORTED' | 'CURRENCY';

export interface BankPreview {
  importId: string;
  fileName: string;
  statement: Omit<BankStatement, 'lines'>;
  bankAccount: { id: string; name: string; accountId: string; currency: string } | null;
  /** Suggested name for a new bank account. */
  suggestedName: string;
  lines: (BankStatement['lines'][number] & { alreadyImported: boolean })[];
  newLines: number;
  /** The previous statement's closing balance, when it does not match this opening balance. */
  previousClosing: string | null;
  review: BankReview[];
}

/**
 * Key that identifies an operation across overlapping statements: the bank reference when
 * there is one, otherwise the label; plus date and amount, and a counter for identical rows.
 */
export function dedupeKeys(lines: BankStatement['lines']): string[] {
  const seen = new Map<string, number>();
  return lines.map((l) => {
    const base = `${l.date}|${l.amount}|${(l.reference ?? l.label).replace(/\s+/g, ' ')}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return `${base}|${n}`;
  });
}

async function readStatement(content: Buffer): Promise<BankStatement> {
  try {
    return parseBiatStatement(await pdfTextItems(content));
  } catch (e) {
    if (e instanceof BankStatementError) throw new AppError(422, e.code, e.message, e.details);
    throw e;
  }
}

async function findBankAccount(tx: Tx, s: BankStatement) {
  if (!s.iban) return null;
  const [found] = await tx.select().from(bankAccounts).where(eq(bankAccounts.iban, s.iban));
  return found ?? null;
}

/** Closing balance of the latest confirmed statement of this account ending before `from`. */
async function previousClosing(tx: Tx, bankAccountId: string, from: string | null) {
  const rows = await tx
    .select({ details: imports.details })
    .from(imports)
    .where(
      and(
        eq(imports.kind, 'bank'),
        isNotNull(imports.confirmedAt),
        sql`${imports.details}->>'bankAccountId' = ${bankAccountId}`,
        from ? sql`${imports.details}->>'periodTo' < ${from}` : undefined,
      ),
    )
    .orderBy(desc(sql`${imports.details}->>'periodTo'`))
    .limit(1);
  return rows[0]?.details?.closingBalance ?? null;
}

const suggestName = (s: BankStatement) =>
  `${s.bank} ${s.currency}${s.accountNumber ? ` ${s.accountNumber.replace(/\s/g, '').slice(-4)}` : ''}`;

export async function previewBank(
  tx: Tx,
  ids: { tenantId: string; userId: string },
  file: { name: string; content: Buffer },
): Promise<BankPreview> {
  if (file.content.length > BANK_MAX_BYTES) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'Fichier trop volumineux (5 Mo au plus)');
  }
  const fileHash = createHash('sha256').update(file.content).digest('hex');
  const same = await tx
    .select({ id: imports.id, confirmedAt: imports.confirmedAt })
    .from(imports)
    .where(and(eq(imports.kind, 'bank'), eq(imports.fileHash, fileHash)));
  if (same.some((r) => r.confirmedAt))
    throw conflict('DUPLICATE_FILE', 'Ce relevé a déjà été importé');

  const statement = await readStatement(file.content);
  const bankAccount = await findBankAccount(tx, statement);
  const keys = dedupeKeys(statement.lines);
  const existing = bankAccount
    ? new Set(
        (
          await tx
            .select({ key: bankLines.dedupeKey })
            .from(bankLines)
            .where(
              and(eq(bankLines.bankAccountId, bankAccount.id), inArray(bankLines.dedupeKey, keys)),
            )
        ).map((r) => r.key),
      )
    : new Set<string>();
  const lines = statement.lines.map((l, i) => ({ ...l, alreadyImported: existing.has(keys[i]!) }));
  const newLines = lines.filter((l) => !l.alreadyImported).length;

  const review: BankReview[] = [];
  if (!bankAccount) review.push('NEW_ACCOUNT');
  if (statement.currency !== 'TND') review.push('CURRENCY');
  if (newLines < lines.length) review.push('ALREADY_IMPORTED');
  let previous: string | null = null;
  if (bankAccount) {
    const closing = await previousClosing(tx, bankAccount.id, statement.periodFrom);
    if (closing && !Money.fromString(closing).equals(Money.fromString(statement.openingBalance))) {
      previous = closing;
      review.push('GAP');
    }
  }

  const { lines: _lines, ...summary } = statement;
  const details = {
    bankAccountId: bankAccount?.id ?? null,
    periodFrom: statement.periodFrom,
    periodTo: statement.periodTo,
    openingBalance: statement.openingBalance,
    closingBalance: statement.closingBalance,
    currency: statement.currency,
    iban: statement.iban,
  };
  let importId = same[0]?.id;
  if (!importId) {
    const [row] = await tx
      .insert(imports)
      .values({
        tenantId: ids.tenantId,
        kind: 'bank',
        fileHash,
        originalName: file.name.slice(0, 255),
        content: file.content,
        partnerName: `${statement.bank} ${statement.currency}`,
        documentNumber:
          statement.periodFrom && statement.periodTo
            ? `${statement.periodFrom}/${statement.periodTo}`
            : null,
        review,
        details,
        createdBy: ids.userId,
      })
      .returning({ id: imports.id });
    importId = row!.id;
  }

  return {
    importId,
    fileName: file.name,
    statement: summary,
    bankAccount: bankAccount
      ? {
          id: bankAccount.id,
          name: bankAccount.name,
          accountId: bankAccount.accountId,
          currency: bankAccount.currency,
        }
      : null,
    suggestedName: suggestName(statement),
    lines,
    newLines,
    previousClosing: previous,
    review,
  };
}

/**
 * Adds the statement's new operations. A first statement for an IBAN creates the bank
 * account, tied to the chosen ledger account (class 5, postable).
 */
export async function confirmBank(
  tx: Tx,
  ids: { tenantId: string; userId: string },
  importId: string,
  choices: { accountId?: string | null; name?: string | null },
): Promise<{ bankAccountId: string; added: number; skipped: number }> {
  const [row] = await tx
    .select()
    .from(imports)
    .where(and(eq(imports.id, importId), eq(imports.kind, 'bank')));
  if (!row) throw notFound('Import');
  if (row.confirmedAt) throw conflict('IMPORT_DONE', 'Ce relevé est déjà importé');

  const statement = await readStatement(row.content);
  let bankAccount: Awaited<ReturnType<typeof findBankAccount>> | undefined = await findBankAccount(
    tx,
    statement,
  );
  if (!bankAccount) {
    if (!choices.accountId) {
      throw new AppError(
        400,
        'BANK_ACCOUNT_REQUIRED',
        'Choisissez le compte comptable de ce compte bancaire',
      );
    }
    const [ledger] = await tx.select().from(accounts).where(eq(accounts.id, choices.accountId));
    if (!ledger || !ledger.isPostable || ledger.archivedAt || !ledger.code.startsWith('5')) {
      throw new AppError(
        400,
        'BANK_ACCOUNT_INVALID',
        'Choisissez un compte de trésorerie (classe 5) imputable et actif',
      );
    }
    [bankAccount] = await tx
      .insert(bankAccounts)
      .values({
        tenantId: ids.tenantId,
        accountId: ledger.id,
        name: (choices.name?.trim() || suggestName(statement)).slice(0, 80),
        bank: statement.bank,
        iban: statement.iban,
        accountNumber: statement.accountNumber,
        currency: statement.currency,
      })
      .returning();
  }

  const keys = dedupeKeys(statement.lines);
  const inserted = await tx
    .insert(bankLines)
    .values(
      statement.lines.map((l, i) => ({
        tenantId: ids.tenantId,
        bankAccountId: bankAccount!.id,
        importId: row.id,
        date: l.date,
        valueDate: l.valueDate,
        label: l.label,
        reference: l.reference,
        amount: l.amount,
        dedupeKey: keys[i]!,
      })),
    )
    .onConflictDoNothing({ target: [bankLines.bankAccountId, bankLines.dedupeKey] })
    .returning({ id: bankLines.id });

  await tx
    .update(imports)
    .set({
      confirmedAt: new Date(),
      details: { ...(row.details ?? {}), bankAccountId: bankAccount!.id },
    })
    .where(eq(imports.id, row.id));
  await recordAudit(tx, {
    tenantId: ids.tenantId,
    userId: ids.userId,
    action: 'import.confirm',
    targetType: 'import',
    targetId: row.id,
    details: {
      kind: 'bank',
      file: row.originalName,
      bankAccount: bankAccount!.name,
      currency: bankAccount!.currency,
      period: { from: statement.periodFrom, to: statement.periodTo },
      added: inserted.length,
      skipped: statement.lines.length - inserted.length,
    },
  });

  return {
    bankAccountId: bankAccount!.id,
    added: inserted.length,
    skipped: statement.lines.length - inserted.length,
  };
}

/** Bank accounts with their ledger account, line counts and last known balance. */
export async function listBankAccounts(tx: Tx) {
  const rows = await tx
    .select({
      id: bankAccounts.id,
      name: bankAccounts.name,
      bank: bankAccounts.bank,
      iban: bankAccounts.iban,
      currency: bankAccounts.currency,
      accountId: bankAccounts.accountId,
      accountCode: accounts.code,
      accountLabel: accounts.label,
      lines: sql<number>`(select count(*)::int from bank_lines l where l.bank_account_id = ${bankAccounts.id})`,
      unmatched: sql<number>`(select count(*)::int from bank_lines l where l.bank_account_id = ${bankAccounts.id} and l.status = 'unmatched')`,
    })
    .from(bankAccounts)
    .innerJoin(accounts, eq(accounts.id, bankAccounts.accountId))
    .orderBy(asc(bankAccounts.name));
  const out = [];
  for (const r of rows) {
    const [last] = await tx
      .select({ details: imports.details })
      .from(imports)
      .where(
        and(
          eq(imports.kind, 'bank'),
          isNotNull(imports.confirmedAt),
          sql`${imports.details}->>'bankAccountId' = ${r.id}`,
        ),
      )
      .orderBy(desc(sql`${imports.details}->>'periodTo'`))
      .limit(1);
    out.push({
      ...r,
      statementBalance: last?.details?.closingBalance ?? null,
      statementDate: last?.details?.periodTo ?? null,
    });
  }
  return out;
}

export async function listBankLines(tx: Tx, bankAccountId: string) {
  return tx
    .select({
      id: bankLines.id,
      date: bankLines.date,
      valueDate: bankLines.valueDate,
      label: bankLines.label,
      reference: bankLines.reference,
      amount: bankLines.amount,
      status: bankLines.status,
      entryId: bankLines.entryId,
      entryNumber: journalEntries.number,
      amountTnd: bankLines.amountTnd,
      rate: bankLines.rate,
    })
    .from(bankLines)
    .leftJoin(journalEntries, eq(journalEntries.id, bankLines.entryId))
    .where(eq(bankLines.bankAccountId, bankAccountId))
    .orderBy(desc(bankLines.date), desc(bankLines.createdAt))
    .limit(1000);
}
