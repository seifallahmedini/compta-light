import { isValidIsoDate } from '../entries.js';
import { normalizeMf } from '../matriculeFiscal.js';
import { Money } from '../money.js';
import type { DocumentSuggestions } from '../schemas/documents.js';

/**
 * Suggestions read from the text of a PDF receipt or invoice: date, the other party's matricule
 * fiscal and the totals, each with the line it was read from so the owner can check it. Only
 * suggestions: the owner confirms every value before anything is posted.
 */

/**
 * An amount as printed: Tunisian "1.234,500", "1 234,500", "1234.500", "59,5", or English
 * "4,670.000" (foreign clients' invoices).
 */
const AMOUNT =
  /\d{1,3}(?:,\d{3})+\.\d{1,3}|\d{1,3}(?:[ \u00a0\u202f.]\d{3})+(?:,\d{1,3})?|\d+(?:[.,]\d{1,3})?/g;

/**
 * Reads one printed amount. With both separators, the last one is the decimal one ("1.234,500",
 * "4,670.000"); a single comma is decimal ("12,500"), several are thousands ("1,234,567").
 */
export function parsePrintedAmount(raw: string): Money | null {
  const s = raw.replace(/[\s\u00a0\u202f]/g, '');
  let intPart = s;
  let dec = '';
  const comma = s.lastIndexOf(',');
  const dot = s.lastIndexOf('.');
  const commas = s.split(',').length - 1;
  if (comma >= 0 && dot > comma) {
    // English: commas group thousands, the dot is decimal.
    intPart = s.slice(0, dot).replace(/,/g, '');
    dec = s.slice(dot + 1);
  } else if (commas > 1 && dot < 0) {
    intPart = s.replace(/,/g, '');
  } else if (comma >= 0) {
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
  totalTtc:
    /(total\s*t\.?t\.?c|montant\s*t\.?t\.?c|net\s*[àa]\s*payer|total\s*[àa]\s*payer|balance\s*due|amount\s*due|total\s*due)/i,
  totalHt: /(total\s*h\.?t|montant\s*h\.?t|total\s*hors\s*taxes?|^\s*sub\s*-?total)/i,
  tva: /(total\s*t\.?v\.?a|montant\s*t\.?v\.?a|^\s*t\.?v\.?a\b|total\s*tax\b)/i,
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
/** Any matricule fiscal, to skip its line when looking for a name. */
const MF_ANY = /\b\d{7}\s*\/?\s*[A-Z]\s*\/?\s*[A-Z]\s*\/?\s*[A-Z]\s*\/?\s*\d{3}\b/;
const MF = /\b(\d{7})\s*\/?\s*([A-Z])\s*\/?\s*([A-Z])\s*\/?\s*([A-Z])\s*\/?\s*(\d{3})\b/g;

const pad = (n: string) => n.padStart(2, '0');

/** Words that start a document's labels, never a supplier's name. */
const NOT_A_NAME =
  /^(facture|note|devis|bon|ticket|re[çc]u|date|n[°o]|num[ée]ro|client|t[ée]l|fax|e-?mail|adresse|rue|avenue|av\.|route|bp|code|mf|m\.f|matricule|page|total|montant|tva|timbre|r[ée]f|www\.|http|bill\s*to|ship\s*to|invoice|tax|factur[ée]\s*[àa]|doit)(?=$|[\s:.°'’-])/i;
/** E-mail addresses, web addresses and phone numbers are contact lines, never names. */
const CONTACT = /@|www\.|https?:|^\+?[\d\s().-]{8,}$/i;
/** Where the client's block starts: "Facturé à", "Client", "Bill to". */
const CLIENT_LABEL = /^(factur[ée]\s*[àa]|client|doit|bill\s*to|sold\s*to)\b\s*:?\s*/i;
/** The same label printed at the end of a line, e.g. "Date 30-04-2026 CLIENT". */
const CLIENT_LABEL_AT_END = /\b(factur[ée]\s*[àa]|client|doit|bill\s*to|sold\s*to)\s*:?\s*$/i;

/** "PAPETERIE DU LAC" → "Papeterie du Lac"; names already in mixed case are kept. */
function displayName(line: string): string {
  if (line !== line.toUpperCase()) return line;
  const small = new Set(['du', 'de', 'des', 'la', 'le', 'les', 'et', 'en', 'au', 'aux']);
  return line
    .toLowerCase()
    .split(/(\s+)/)
    .map((w, i) => (i > 0 && small.has(w) ? w : w.replace(/^(\p{L})/u, (c) => c.toUpperCase())))
    .join('');
}

/** The supplier's name: the first line that reads like a name, among the first lines. */
function nameLine(lines: string[]): string | null {
  for (const line of lines.slice(0, 6)) {
    if (NOT_A_NAME.test(line)) continue;
    if (CONTACT.test(line)) continue;
    if (MF_ANY.test(line.toUpperCase())) continue;
    const letters = (line.match(/\p{L}/gu) ?? []).length;
    const digits = (line.match(/\d/g) ?? []).length;
    if (letters >= 3 && digits <= 2 && line.length <= 60) return line;
  }
  return null;
}

/** The client's name: on the label's line, or the line after it, before any "Date" on it. */
function clientLine(lines: string[]): string | null {
  const i = lines.findIndex((l) => CLIENT_LABEL.test(l) || CLIENT_LABEL_AT_END.test(l));
  if (i < 0) return null;
  // A label ending its line has the name on the lines after it.
  const own = CLIENT_LABEL.test(lines[i]!) ? lines[i]!.replace(CLIENT_LABEL, '') : '';
  const candidates = [own, ...lines.slice(i + 1, i + 3)];
  for (const raw of candidates) {
    const line = raw.replace(/\s*(invoice\s*)?date\b.*$/i, '').trim();
    if (!line || CONTACT.test(line) || MF_ANY.test(line.toUpperCase())) continue;
    if ((line.match(/\p{L}/gu) ?? []).length >= 3 && line.length <= 60) return line;
  }
  return null;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  janv: 1,
  janvier: 1,
  january: 1,
  feb: 2,
  fev: 2,
  fév: 2,
  fevr: 2,
  févr: 2,
  février: 2,
  fevrier: 2,
  february: 2,
  mar: 3,
  mars: 3,
  march: 3,
  apr: 4,
  avr: 4,
  avril: 4,
  april: 4,
  may: 5,
  mai: 5,
  jun: 6,
  juin: 6,
  june: 6,
  jul: 7,
  juil: 7,
  juillet: 7,
  july: 7,
  aug: 8,
  aou: 8,
  aoû: 8,
  aout: 8,
  août: 8,
  august: 8,
  sep: 9,
  sept: 9,
  septembre: 9,
  september: 9,
  oct: 10,
  octobre: 10,
  october: 10,
  nov: 11,
  novembre: 11,
  november: 11,
  dec: 12,
  déc: 12,
  decembre: 12,
  décembre: 12,
  december: 12,
};
/** "November 30, 2026" or "30 novembre 2026". */
const DATE_WORDS =
  /\b(?:(\p{L}{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})|(\d{1,2})\s+(\p{L}{3,9})\.?\s+(\d{4}))\b/gu;

/** ISO codes and symbols of the currencies foreign clients and suppliers invoice in. */
const CURRENCY = /(?:\b(USD|EUR|GBP|CHF|CAD|SAR|AED|QAR|LYD|DZD|MAD)\b|([$€£]))/;
const SYMBOLS: Record<string, string> = { $: 'USD', '€': 'EUR', '£': 'GBP' };

const REFERENCE = [
  /\binvoice\s*(?:#|n[°o]\.?|no\.?|number)\s*:?\s*([A-Z0-9][\w\-/.]{0,29})/i,
  /(?:facture|note d[’']honoraires|avoir)\s*(?:n[°o]\.?|num[ée]ro)\s*:?\s*([A-Z0-9][\w\-/.]{0,29})/i,
  /\b(?:ticket|re[çc]u)\s*(?:n[°o]\.?)?\s*:?\s*([A-Z0-9][\w\-/.]{0,29})/i,
  /\br[ée]f(?:[ée]rence)?\.?\s*:?\s*([A-Z0-9][\w\-/.]{0,29})/i,
];

const RATES = [
  { code: 'TVA19', bp: 1900n },
  { code: 'TVA13', bp: 1300n },
  { code: 'TVA7', bp: 700n },
  { code: 'TVA0', bp: 0n },
] as const;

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

  // Lines that say "date" first, due dates last.
  const rank = (l: string) =>
    /(due|[ée]ch[ée]ance|limite)/i.test(l) ? 2 : /date/i.test(l) ? 0 : 1;
  const dated = [...lines].sort((a, b) => rank(a) - rank(b));
  outer: for (const line of dated) {
    for (const m of line.matchAll(DATE)) {
      const iso = `${m[3]}-${pad(m[2]!)}-${pad(m[1]!)}`;
      if (isValidIsoDate(iso)) {
        s.date = { value: iso, text: line };
        break outer;
      }
    }
    for (const m of line.matchAll(DATE_WORDS)) {
      const [month, day, year] = m[1] ? [m[1], m[2]!, m[3]!] : [m[5]!, m[4]!, m[6]!];
      const n = MONTHS[month.toLowerCase()];
      const iso = n ? `${year}-${pad(String(n))}-${pad(day)}` : '';
      if (n && isValidIsoDate(iso)) {
        s.date = { value: iso, text: line };
        break outer;
      }
    }
  }

  const ours = normalizeMf(companyMf);
  // Our own matricule above the client's block: we issued it, it is a sale. Without a client
  // label the text cannot tell the issuer from the client (an invoice sent to us often names us
  // at the top), so it does not decide: the AI reading, which reads the layout, does.
  const clientAt = lines.findIndex((l) => CLIENT_LABEL.test(l) || CLIENT_LABEL_AT_END.test(l));
  const ownLine =
    ours && clientAt >= 0
      ? lines
          .slice(0, clientAt)
          .find((l) =>
            [...l.toUpperCase().matchAll(MF)].some(
              (m) => normalizeMf(m.slice(1, 6).join('')) === ours,
            ),
          )
      : undefined;
  if (ownLine) s.direction = { value: 'sale', text: ownLine };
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

  // A name only when the text also reads like a receipt or an invoice.
  const looksLikeReceipt = Object.keys(s).length > 0 || REFERENCE.some((re) => re.test(text));
  const name = !looksLikeReceipt ? null : s.direction ? clientLine(lines) : nameLine(lines);
  if (name) s.partnerName = { value: s.direction ? name : displayName(name), text: name };

  refs: for (const line of lines) {
    for (const re of REFERENCE) {
      const m = re.exec(line);
      if (m && /\d/.test(m[1]!)) {
        s.reference = { value: m[1]!.replace(/[.,;:]+$/, ''), text: line };
        break refs;
      }
    }
  }

  if (s.totalHt && s.tva) {
    const ht = Money.fromString(s.totalHt.value);
    const tva = Money.fromString(s.tva.value);
    const rate = RATES.find((r) => {
      const expected = (ht.millimes * r.bp) / 10000n;
      const diff = tva.millimes - expected;
      return (diff < 0n ? -diff : diff) <= 10n;
    });
    if (rate) s.taxCode = { value: rate.code, text: `${s.totalHt.text} / ${s.tva.text}` };
  }

  // A foreign currency on the total's line (or anywhere near "total" when not on it).
  const totalLine = s.totalTtc?.text ?? lines.find((l) => /total|due|payer/i.test(l)) ?? '';
  const cur = CURRENCY.exec(totalLine) ?? null;
  if (cur && !/\b(TND|DT)\b/.test(totalLine)) {
    s.currency = { value: cur[1] ?? SYMBOLS[cur[2]!]!, text: totalLine };
    s.notes = [...(s.notes ?? []), 'FOREIGN_CURRENCY'];
  }

  // Read from the text layer: exact, so sure.
  for (const key of Object.keys(s) as (keyof DocumentSuggestions)[]) {
    const v = s[key];
    if (v && typeof v === 'object' && 'value' in v) {
      Object.assign(v, { confidence: 'high', source: 'text' });
    }
  }
  return s;
}
