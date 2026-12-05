import { Money } from './money.js';

/**
 * An amount in French words, in dinars and millimes, as written at the foot of an invoice
 * ("Arrêtée la présente facture à la somme de …"). Traditional spelling: hyphens below one
 * hundred, "et un" for 21–71, "quatre-vingts" and "cents" plural only when they end the number,
 * "mille" invariable.
 */
export function amountInWords(amount: string | Money): string {
  const m = typeof amount === 'string' ? Money.fromString(amount) : amount;
  const negative = m.isNegative();
  const millimes = negative ? -m.millimes : m.millimes;
  const dinars = millimes / 1000n;
  const rest = millimes % 1000n;

  let text: string;
  if (dinars === 0n) text = 'zéro dinar';
  else if (dinars % 1_000_000n === 0n) text = `${words(dinars)} de dinars`;
  else text = `${words(dinars)} ${dinars === 1n ? 'dinar' : 'dinars'}`;
  if (rest > 0n) text += ` et ${words(rest)} ${rest === 1n ? 'millime' : 'millimes'}`;
  return negative ? `moins ${text}` : text;
}

const UNITS = [
  'zéro',
  'un',
  'deux',
  'trois',
  'quatre',
  'cinq',
  'six',
  'sept',
  'huit',
  'neuf',
  'dix',
  'onze',
  'douze',
  'treize',
  'quatorze',
  'quinze',
  'seize',
  'dix-sept',
  'dix-huit',
  'dix-neuf',
];
const TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];

/** 0–99. `last`: the group ends the whole number ("quatre-vingts" takes its s). */
function belowHundred(n: number, last: boolean): string {
  if (n < 20) return UNITS[n]!;
  if (n < 70) {
    const t = Math.floor(n / 10);
    const u = n % 10;
    if (u === 0) return TENS[t]!;
    return u === 1 ? `${TENS[t]} et un` : `${TENS[t]}-${UNITS[u]}`;
  }
  if (n < 80) return n === 71 ? 'soixante et onze' : `soixante-${UNITS[n - 60]}`;
  if (n === 80) return last ? 'quatre-vingts' : 'quatre-vingt';
  return `quatre-vingt-${UNITS[n - 80]}`;
}

/** 0–999 (0 gives ""). */
function belowThousand(n: number, last: boolean): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h === 1) parts.push('cent');
  else if (h > 1) parts.push(r === 0 && last ? `${UNITS[h]} cents` : `${UNITS[h]} cent`);
  if (r > 0) parts.push(belowHundred(r, last));
  return parts.join(' ');
}

function words(value: bigint): string {
  if (value === 0n) return 'zéro';
  const groups: [bigint, string, string][] = [
    [1_000_000_000n, 'milliard', 'milliards'],
    [1_000_000n, 'million', 'millions'],
  ];
  const parts: string[] = [];
  let n = value;
  for (const [size, one, many] of groups) {
    const q = n / size;
    if (q > 0n) {
      parts.push(`${words(q)} ${q === 1n ? one : many}`);
      n %= size;
    }
  }
  const thousands = Number(n / 1000n);
  const rest = Number(n % 1000n);
  if (thousands === 1) parts.push('mille');
  else if (thousands > 1) parts.push(`${belowThousand(thousands, false)} mille`);
  if (rest > 0) parts.push(belowThousand(rest, true));
  return parts.join(' ');
}
