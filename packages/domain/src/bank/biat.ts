import { Money } from '../money.js';
import {
  BankStatementError,
  type BankStatement,
  type StatementLine,
  type TextItem,
} from './types.js';

/**
 * Reads a BIAT "Relevé de compte mensuel" PDF from its positioned text.
 *
 * The statement is a table whose columns are announced by a header row (Date, Libellé de
 * l'opération, Référence, Date de valeur, Débit, Crédit). Columns are located from that
 * header on each page, so small layout shifts do not matter. Debit and credit are only told
 * apart by position, which is why the result is checked against the printed balances:
 * opening + credits − debits must equal the closing balance, or the statement is refused.
 */

const DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const AMOUNT = /^-?\d{1,3}(?:[ \u00a0\u202f]\d{3})*,\d{2,3}$/;
const ROW_TOLERANCE = 2.5;

const iso = (d: string) => {
  const m = DATE.exec(d.trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
const money = (s: string) => Money.fromString(s.replace(/[ \u00a0\u202f]/g, '').replace(',', '.'));
const isAmount = (s: string) => AMOUNT.test(s.trim());

type Column = 'date' | 'label' | 'reference' | 'valueDate' | 'debit' | 'credit';

interface Columns {
  /** Header centres: headings are centred over their column, cell text is not. */
  centers: [Column, number][];
  date: number;
  headerY: number;
}

/** Groups items of one page into rows (same baseline), top to bottom, left to right. */
function rows(items: TextItem[]): TextItem[][] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const out: TextItem[][] = [];
  for (const it of sorted) {
    const row = out.at(-1);
    if (row && Math.abs(row[0]!.y - it.y) <= ROW_TOLERANCE) row.push(it);
    else out.push([it]);
  }
  return out.map((r) => r.sort((a, b) => a.x - b.x));
}

function columns(page: TextItem[]): Columns | null {
  const find = (re: RegExp) => page.find((i) => re.test(i.str.trim()));
  const debit = find(/^Débit$/);
  const credit = find(/^Crédit$/);
  const date = find(/^Date$/);
  const label = find(/^Libellé/);
  const reference = find(/^Référence$/);
  const valueDate = find(/^Date de valeur$/);
  if (!debit || !credit || !date || !label) return null;
  const center = (i: TextItem) => i.x + i.width / 2;
  const centers: [Column, number][] = [
    ['date', center(date)],
    ['label', center(label)],
    ['debit', center(debit)],
    ['credit', center(credit)],
  ];
  if (reference) centers.push(['reference', center(reference)]);
  if (valueDate) centers.push(['valueDate', center(valueDate)]);
  return { centers, date: date.x, headerY: debit.y };
}

/** The column whose header centre is closest to the item's centre. */
function columnOf(it: TextItem, c: Columns): Column {
  const center = it.x + it.width / 2;
  let best = c.centers[0]!;
  for (const col of c.centers)
    if (Math.abs(col[1] - center) < Math.abs(best[1] - center)) best = col;
  return best[0];
}
const side = (it: TextItem, c: Columns): 'debit' | 'credit' =>
  columnOf(it, c) === 'credit' ? 'credit' : 'debit';

/** The text right after a "Label :" item, on the same row or in the same string. */
function after(all: TextItem[], label: RegExp): string | null {
  const it = all.find((i) => label.test(i.str));
  if (!it) return null;
  const inline = it.str
    .replace(label, '')
    .replace(/^\s*:?\s*/, '')
    .trim();
  if (inline) return inline;
  const next = all
    .filter((i) => i.page === it.page && Math.abs(i.y - it.y) <= ROW_TOLERANCE && i.x > it.x)
    .sort((a, b) => a.x - b.x)[0];
  return next?.str.trim() || null;
}

/**
 * Joins pieces of text that touch on the same baseline ("1" + "250,000", or word by word as
 * some PDF writers emit them). Columns are far apart, so cells never touch each other.
 */
export function mergeTouching(items: TextItem[], gap = 3): TextItem[] {
  const sorted = [...items].sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  const out: TextItem[] = [];
  for (const it of sorted) {
    const prev = out.at(-1);
    const space = prev ? it.x - (prev.x + prev.width) : Infinity;
    if (
      prev &&
      prev.page === it.page &&
      Math.abs(prev.y - it.y) < 0.6 &&
      space < gap &&
      space > -1
    ) {
      out[out.length - 1] = {
        ...prev,
        str: `${prev.str}${space > 0.8 ? ' ' : ''}${it.str}`,
        width: it.x + it.width - prev.x,
      };
    } else out.push({ ...it });
  }
  return out;
}

export function looksLikeBiatStatement(items: TextItem[]): boolean {
  const text = items.map((i) => i.str).join(' ');
  return (
    /RELEV[ÉE] DE COMPTE/i.test(text) &&
    /BIAT/i.test(text) &&
    /Débit/.test(text) &&
    /Crédit/.test(text)
  );
}

export function parseBiatStatement(raw: TextItem[]): BankStatement {
  const items = mergeTouching(raw);
  if (!looksLikeBiatStatement(items)) {
    throw new BankStatementError(
      'BANK_UNKNOWN_FORMAT',
      'Ce fichier n’est pas un relevé de compte BIAT reconnu (relevé mensuel au format PDF)',
    );
  }

  const meta = {
    accountNumber: after(items, /^N° de compte\s*:?/i),
    currency: (after(items, /^Devise\s*:?/i) ?? 'TND').slice(0, 3).toUpperCase(),
    rib: after(items, /^RIB\s*:?/i)?.replace(/\s/g, '') ?? null,
    iban: after(items, /^IBAN\s*:?/i)?.replace(/\s/g, '') ?? null,
    periodFrom: iso(after(items, /^Du\s*:/) ?? ''),
    periodTo: iso(after(items, /^Au\s*:/) ?? ''),
  };

  let opening: Money | null = null;
  let closing: Money | null = null;
  const lines: StatementLine[] = [];
  const pages = [...new Set(items.map((i) => i.page))].sort((a, b) => a - b);

  for (const p of pages) {
    const pageItems = items.filter((i) => i.page === p);
    const c = columns(pageItems);
    if (!c) continue;
    let lastOpY = Infinity;
    for (const row of rows(pageItems.filter((i) => i.y < c.headerY - ROW_TOLERANCE))) {
      const text = row.map((i) => i.str.trim()).join(' ');
      const amounts = row.filter(
        (i) => isAmount(i.str) && ['debit', 'credit'].includes(columnOf(i, c)),
      );
      const signed = (it: TextItem) =>
        side(it, c) === 'credit' ? money(it.str) : money(it.str).neg();

      const first = row[0]!;
      const isOperation = Math.abs(first.x - c.date) < 30 && iso(first.str) !== null;
      // Balance rows carry one amount and no operation date ("Solde au …" is printed a few
      // points away from its amount). Before the first operation: the opening balance. After
      // them: the totals (two amounts, skipped) and, last, the closing balance.
      if (!isOperation && amounts.length === 1) {
        if (lines.length === 0 && opening === null) opening = signed(amounts[0]!);
        else if (lines.length > 0) closing = signed(amounts[0]!);
        continue;
      }
      if (!isOperation && amounts.length > 1) continue;

      const date = isOperation ? iso(first.str) : null;
      if (date) {
        if (amounts.length !== 1) {
          throw new BankStatementError(
            'BANK_UNREADABLE_LINE',
            `Ligne du ${first.str} illisible : ${text}`,
            { line: text },
          );
        }
        // Cell text is left-aligned, so a short label can sit nearer the Date heading than its
        // own: only a real date belongs to a date column, anything else is label text.
        const cellColumn = (i: TextItem): Column => {
          const col = columnOf(i, c);
          if ((col === 'date' || col === 'valueDate') && !iso(i.str))
            return col === 'date' ? 'label' : 'reference';
          return col;
        };
        const inColumn = (col: Column) => row.filter((i) => i !== first && cellColumn(i) === col);
        const labelParts = inColumn('label');
        const refParts = inColumn('reference');
        const valueParts = inColumn('valueDate');
        lastOpY = first.y;
        lines.push({
          date,
          valueDate: iso(
            valueParts
              .map((i) => i.str)
              .join('')
              .trim(),
          ),
          label: labelParts
            .map((i) => i.str.trim())
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim(),
          reference:
            refParts
              .map((i) => i.str.trim())
              .join(' ')
              .trim() || null,
          amount: signed(amounts[0]!).toString(),
        });
      } else if (lines.length && amounts.length === 0 && lastOpY - first.y < 16) {
        // A label that wraps onto the row just below belongs to the operation above.
        if (row.every((i) => columnOf(i, c) === 'label') && !/^(Totaux|Solde)\b/.test(text)) {
          const last = lines.at(-1)!;
          last.label = `${last.label} ${text}`.replace(/\s+/g, ' ').trim();
        }
      }
    }
  }

  if (opening === null || closing === null) {
    throw new BankStatementError(
      'BANK_UNKNOWN_FORMAT',
      'Soldes de début ou de fin introuvables dans le relevé',
    );
  }
  const computed = lines.reduce((s, l) => s.add(Money.fromString(l.amount)), opening);
  if (!computed.equals(closing)) {
    throw new BankStatementError(
      'BANK_BALANCE_MISMATCH',
      `Le relevé ne se lit pas correctement : solde initial + opérations = ${computed.toString()}, solde final imprimé ${closing.toString()}`,
      { computed: computed.toString(), closing: closing.toString() },
    );
  }

  // The holder's name is the first line under "Titulaire du compte" (within the address block).
  const holder = (() => {
    const h = items.find((i) => /^Titulaire du compte/.test(i.str));
    if (!h) return null;
    const below = items
      .filter(
        (i) =>
          i.page === h.page &&
          i.y < h.y &&
          h.y - i.y < 30 &&
          Math.abs(i.x - h.x) < 150 &&
          /[A-Z]{3}/.test(i.str) &&
          !isAmount(i.str),
      )
      .sort((a, b) => b.y - a.y)[0];
    return below?.str.trim() ?? null;
  })();

  return {
    bank: 'BIAT',
    ...meta,
    holder,
    openingBalance: opening.toString(),
    closingBalance: closing.toString(),
    lines,
  };
}
