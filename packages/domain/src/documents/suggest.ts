import { isValidIsoDate } from '../entries.js';
import { normalizeMf } from '../matriculeFiscal.js';
import { Money } from '../money.js';
import type { DocumentSuggestions } from '../schemas/documents.js';

/**
 * Suggestions read from the text of a PDF receipt or invoice: date, the other party's matricule
 * fiscal and the totals, each with the line it was read from so the owner can check it. Only
 * suggestions: the owner confirms every value before anything is posted.
 */

/** An amount as printed on Tunisian invoices: "1.234,500", "1 234,500", "1234.500", "59,5". */
const AMOUNT = /\d{1,3}(?:[ \u00a0\u202f.]\d{3})+(?:,\d{1,3})?|\d+(?:[.,]\d{1,3})?/g;

/** Reads one printed amount; the last separator followed by 1 to 3 digits is the decimal one. */
export function parsePrintedAmount(raw: string): Money | null {
  const s = raw.replace(/[\s\u00a0\u202f]/g, '');
  let intPart = s;
  let dec = '';
  const comma = s.lastIndexOf(',');
  if (comma >= 0) {
    intPart = s.slice(0, comma).replace(/\./g, '');
    dec = s.slice(comma + 1);
  } else {
    const dots = s.split('.');
    if (dots.length === 2) {
      intPart = dots[0]!;
      dec = dots[1]!;
    } else if (dots.length > 2) {
      intPart = dots.join('');
    }
  }
  if (!/^\d+$/.test(intPart) || !/^\d{0,3}$/.test(dec)) return null;
  return Money.fromString(dec ? `${intPart}.${dec}` : intPart);
}

const LABELS = {
  totalTtc: /(total\s*t\.?t\.?c|montant\s*t\.?t\.?c|net\s*[àa]\s*payer|total\s*[àa]\s*payer)/i,
  totalHt: /(total\s*h\.?t|montant\s*h\.?t|total\s*hors\s*taxes?)/i,
  tva: /(total\s*t\.?v\.?a|montant\s*t\.?v\.?a|^\s*t\.?v\.?a\b)/i,
} as const;

/** The last amount on a line after its label (the label may carry a rate, e.g. "TVA 19 %"). */
function amountAfter(line: string, label: RegExp): Money | null {
  const m = label.exec(line);
  if (!m) return null;
  const rest = line.slice(m.index + m[0].length);
  const found = [...rest.matchAll(AMOUNT)]
    .filter((a) => !/^\s*%/.test(rest.slice(a.index! + a[0].length)))
    .map((a) => a[0]);
  const last = found.at(-1);
  return last ? parsePrintedAmount(last) : null;
}

const DATE = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g;
const MF = /\b(\d{7})\s*\/?\s*([A-Z])\s*\/?\s*([A-Z])\s*\/?\s*([A-Z])\s*\/?\s*(\d{3})\b/g;

const pad = (n: string) => n.padStart(2, '0');

export function suggestFromText(text: string, companyMf: string): DocumentSuggestions {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const s: DocumentSuggestions = {};

  for (const key of ['totalTtc', 'totalHt', 'tva'] as const) {
    for (const line of lines) {
      // "Total TTC" also matches the TVA label's "total t…": keep TVA lines for TVA only.
      if (key === 'tva' && LABELS.totalTtc.test(line)) continue;
      if (key !== 'tva' && key !== 'totalTtc' && LABELS.totalTtc.test(line)) continue;
      const amount = amountAfter(line, LABELS[key]);
      if (amount) {
        s[key] = { value: amount.toString(), text: line };
        break;
      }
    }
  }

  const dated = [...lines].sort((a, b) => Number(/date/i.test(b)) - Number(/date/i.test(a)));
  outer: for (const line of dated) {
    for (const m of line.matchAll(DATE)) {
      const iso = `${m[3]}-${pad(m[2]!)}-${pad(m[1]!)}`;
      if (isValidIsoDate(iso)) {
        s.date = { value: iso, text: line };
        break outer;
      }
    }
  }

  const ours = normalizeMf(companyMf);
  outerMf: for (const line of lines) {
    for (const m of line.toUpperCase().matchAll(MF)) {
      const mf = normalizeMf(m.slice(1, 6).join(''));
      if (mf && mf !== ours) {
        s.partnerMf = { value: mf, text: line };
        break outerMf;
      }
    }
  }

  if (s.totalHt && s.tva && s.totalTtc) {
    const sum = Money.fromString(s.totalHt.value).add(Money.fromString(s.tva.value));
    const ttc = Money.fromString(s.totalTtc.value);
    if (ttc.equals(sum.add(Money.fromString('1')))) s.notes = ['TOTALS_WITH_STAMP'];
    else if (!ttc.equals(sum)) s.notes = ['TOTALS_MISMATCH'];
  }
  return s;
}
