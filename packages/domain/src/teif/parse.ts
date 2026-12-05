import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { Money } from '../money.js';
import { normalizeMf } from '../matriculeFiscal.js';
import { TeifError, type TeifInvoice, type TeifLine, type TeifParty } from './types.js';

/** Versions accepted by TTN's schema 1.8.8 (the TEIF root `version` attribute). */
export const SUPPORTED_TEIF_VERSIONS = [
  '1.8.1',
  '1.8.2',
  '1.8.3',
  '1.8.4',
  '1.8.5',
  '1.8.6',
  '1.8.7',
  '1.8.8',
];

// Code lists from the Guide d'implémentation TEIF V2.0.
const TAX_TIMBRE = 'I-1601';
const TAX_TVA = 'I-1602';
const AMOUNT = {
  lineHt: 'I-171',
  totalHt: 'I-176',
  taxBase: 'I-177',
  tax: 'I-178',
  totalTtc: 'I-180',
};
const DATE_ISSUE = 'I-31';
const DATE_TTN = 'I-37';
const UNIT_PRICE = 'I-183';
/** Largest CEV image kept (it is a QR code: a few KB). */
const CEV_MAX_BYTES = 200 * 1024;
const PARTY = { supplier: 'I-62', buyer: 'I-64' };

type Node = Record<string, unknown>;
const ARRAYS = new Set([
  'Lin',
  'MoaDetails',
  'AmountDetails',
  'InvoiceTaxDetails',
  'DateText',
  'PartnerDetails',
  'PartnerIdentifier',
  'PartnerAdresses',
  'AdressDescription',
]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: false,
  isArray: (name) => ARRAYS.has(name),
});

const invalid = (reason: string) =>
  new TeifError('TEIF_INVALID', `Fichier TEIF invalide : ${reason}`, { reason });

const asArray = <T>(v: T | T[] | undefined): T[] =>
  v === undefined ? [] : Array.isArray(v) ? v : [v];
const child = (n: unknown, key: string): Node | undefined =>
  n && typeof n === 'object' ? ((n as Node)[key] as Node | undefined) : undefined;
const text = (n: unknown): string | null => {
  if (n === undefined || n === null) return null;
  if (typeof n === 'string') return n;
  if (typeof n === 'object' && '#text' in (n as Node)) return String((n as Node)['#text']);
  return null;
};
const attr = (n: unknown, name: string) =>
  n && typeof n === 'object' ? ((n as Node)[`@${name}`] as string | undefined) : undefined;

/**
 * "1234.56789" or "1234,5" (comma decimals predate 1.8.8) → millimes, rounded half away
 * from zero (the schema allows five decimals).
 */
export function teifAmount(raw: string | null): string {
  if (raw === null) throw invalid('montant manquant');
  const value = raw.trim().replace(',', '.');
  const m = /^(-?)(\d{1,15})(?:\.(\d{1,5}))?$/.exec(value);
  if (!m) throw invalid(`montant illisible « ${raw} »`);
  const [, sign, whole, frac = ''] = m;
  const padded = (frac + '00000').slice(0, 5);
  let millimes = BigInt(whole!) * 1000n + BigInt(padded.slice(0, 3));
  if (Number(padded[3]) >= 5) millimes += 1n;
  return Money.fromMillimes(sign === '-' ? -millimes : millimes).toString();
}

/** "19" or "19.0" or "19,5" → basis points. */
function rateBp(raw: string | null): number {
  const value = Number((raw ?? '').replace(',', '.'));
  if (!Number.isFinite(value) || value < 0 || value > 100)
    throw invalid(`taux illisible « ${raw} »`);
  return Math.round(value * 100);
}

const TVA_CODES: Record<number, string> = { 1900: 'TVA19', 1300: 'TVA13', 700: 'TVA7', 0: 'TVA0' };
const tvaCode = (bp: number) => TVA_CODES[bp] ?? `TVA${bp / 100}`;

/** ddMMyy (or the first part of ddMMyy-ddMMyy, ddMMyyHHmm) → ISO date. */
function teifDate(raw: string): string {
  const m = /^(\d{2})(\d{2})(\d{2})/.exec(raw);
  if (!m) throw invalid(`date illisible « ${raw} »`);
  const [, dd, mm, yy] = m;
  const iso = `20${yy}-${mm}-${dd}`;
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso)
    throw invalid(`date impossible « ${raw} »`);
  return iso;
}

/** The French address block (or the first one), its lines joined with commas. */
function partyAddress(nad: Node | undefined): string | null {
  const blocks = asArray(nad?.PartnerAdresses as Node | Node[] | undefined);
  const block = blocks.find((b) => attr(b, 'lang') === 'fr') ?? blocks[0];
  if (!block) return null;
  const city = [text(block.PostalCode), text(block.CityName)].filter(Boolean).join(' ');
  const parts = [
    ...asArray(block.AdressDescription as unknown).map((d) => text(d)),
    text(block.Street),
    city,
  ].filter((p): p is string => Boolean(p && p.trim()));
  return parts.length ? parts.join(', ') : null;
}

/** "2,500" or "1.000" → "2.5", "1"; null when unreadable. */
function quantity(raw: string | null): string | null {
  if (!raw) return null;
  const v = raw.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  return v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v;
}

/** The CEV only if it is base64 of a PNG no bigger than CEV_MAX_BYTES; anything else is dropped. */
function pngBase64(raw: string | null): string | null {
  if (!raw) return null;
  const b64 = raw.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || (b64.length * 3) / 4 > CEV_MAX_BYTES) return null;
  try {
    const head = atob(b64.slice(0, 12));
    return head.startsWith('\x89PNG\r\n\x1a\n') ? b64 : null;
  } catch {
    return null;
  }
}

/** A key anywhere below a node (for the XAdES SigningTime, nested several levels down). */
function findDeep(n: unknown, key: string, depth = 0): unknown {
  if (!n || typeof n !== 'object' || depth > 8) return undefined;
  if (key in (n as Node)) return (n as Node)[key];
  for (const v of Object.values(n as Node)) {
    const found = findDeep(v, key, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** ddMMyyHHmm → "20yy-MM-ddTHH:mm" (TTN's validation stamp). */
function teifDateTime(raw: string | null): string | null {
  const m = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(raw ?? '');
  return m ? `20${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}` : null;
}

/** Amounts of a block by type code: { 'I-171': '…' }. */
function amounts(details: unknown[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of details) {
    const moa = child(d, 'Moa');
    const code = attr(moa, 'amountTypeCode');
    if (code) out[code] = teifAmount(text(child(moa, 'Amount')));
  }
  return out;
}

function party(details: Node[], functionCode: string): TeifParty {
  const nad = child(
    details.find((d) => attr(d, 'functionCode') === functionCode),
    'Nad',
  );
  const id = asArray(nad?.PartnerIdentifier as Node | Node[] | undefined)[0];
  const raw = text(id) ?? '';
  const type = attr(id, 'type') ?? '';
  const address = partyAddress(nad);
  return {
    identifier: type === 'I-01' ? (normalizeMf(raw) ?? raw) : raw,
    identifierType: type,
    name: text(nad?.PartnerName),
    ...(address ? { address } : {}),
  };
}

/**
 * Reads a TEIF supplier invoice. The XAdES signature is not verified (MVP); the original
 * file is kept by the caller. Throws TeifError with a reason a user can act on.
 */
export function parseTeif(xml: string): TeifInvoice {
  if (/<!DOCTYPE/i.test(xml)) throw invalid('déclaration DOCTYPE refusée');
  const valid = XMLValidator.validate(xml);
  if (valid !== true) throw invalid(`XML mal formé (ligne ${valid.err.line} : ${valid.err.msg})`);

  const doc = parser.parse(xml) as Node;
  const root = child(doc, 'TEIF');
  if (!root) throw invalid('l’élément racine TEIF est absent');
  const version = attr(root, 'version') ?? '';
  if (!SUPPORTED_TEIF_VERSIONS.includes(version)) {
    throw new TeifError(
      'TEIF_UNSUPPORTED_VERSION',
      `Version TEIF ${version || 'absente'} non prise en charge (versions acceptées : ${SUPPORTED_TEIF_VERSIONS.join(', ')})`,
      { version },
    );
  }

  const body = child(root, 'InvoiceBody');
  const bgm = child(body, 'Bgm');
  const number = text(bgm?.DocumentIdentifier);
  if (!body || !number) throw invalid('numéro de facture (Bgm/DocumentIdentifier) absent');
  const documentType = attr(child(bgm, 'DocumentType'), 'code') ?? '';

  const dates = asArray(child(body, 'Dtm')?.DateText as Node[] | undefined);
  const issue = dates.find((d) => attr(d, 'functionCode') === DATE_ISSUE) ?? dates[0];
  if (!issue) throw invalid('date de facture absente');
  const date = teifDate(text(issue) ?? '');

  const partners = asArray(child(body, 'PartnerSection')?.PartnerDetails as Node[] | undefined);
  const header = child(root, 'InvoiceHeader');
  const supplier = party(partners, PARTY.supplier);
  if (!supplier.identifier) {
    // Fall back on the message sender (always the issuer of the invoice).
    supplier.identifier =
      normalizeMf(text(header?.MessageSenderIdentifier) ?? '') ??
      text(header?.MessageSenderIdentifier) ??
      '';
    supplier.identifierType = attr(header?.MessageSenderIdentifier, 'type') ?? '';
  }
  const buyer = party(partners, PARTY.buyer);

  const lines: TeifLine[] = asArray(child(body, 'LinSection')?.Lin as Node[] | undefined).map(
    (lin, i) => {
      const imd = child(lin, 'LinImd');
      const tax = child(lin, 'LinTax');
      const bp = rateBp(text(child(child(tax, 'TaxDetails'), 'TaxRate')));
      const lineAmounts = amounts(asArray(child(lin, 'LinMoa')?.MoaDetails as Node[] | undefined));
      const ht = lineAmounts[AMOUNT.lineHt];
      if (!ht) throw invalid(`ligne ${i + 1} sans montant HT (I-171)`);
      const qty = quantity(text(child(child(lin, 'LinQty'), 'Quantity')));
      const unitPrice = lineAmounts[UNIT_PRICE];
      return {
        label: text(imd?.ItemDescription) ?? text(imd?.ItemCode) ?? `Ligne ${i + 1}`,
        ht,
        taxCode: tvaCode(bp),
        rateBp: bp,
        ...(qty ? { quantity: qty } : {}),
        ...(unitPrice ? { unitPrice } : {}),
      };
    },
  );
  if (lines.length === 0) throw invalid('aucune ligne de facture');

  const taxes: TeifInvoice['taxes'] = [];
  const otherTaxes: TeifInvoice['otherTaxes'] = [];
  let stamp = Money.zero();
  for (const d of asArray(child(body, 'InvoiceTax')?.InvoiceTaxDetails as Node[] | undefined)) {
    const tax = child(d, 'Tax');
    const name = child(tax, 'TaxTypeName');
    const code = attr(name, 'code');
    const bp = rateBp(text(child(child(tax, 'TaxDetails'), 'TaxRate')) ?? '0');
    const a = amounts(asArray(d.AmountDetails as Node[] | undefined));
    const amount = a[AMOUNT.tax] ?? '0.000';
    if (code === TAX_TIMBRE) stamp = stamp.add(Money.fromString(amount));
    else if (code === TAX_TVA) {
      taxes.push({ code: tvaCode(bp), rateBp: bp, base: a[AMOUNT.taxBase] ?? '0.000', amount });
    } else
      otherTaxes.push({
        name: text(name) ?? code ?? 'Taxe',
        rateBp: bp,
        base: a[AMOUNT.taxBase] ?? null,
        amount,
      });
  }

  const totals = amounts(asArray(child(body, 'InvoiceMoa')?.AmountDetails as Node[] | undefined));
  const totalTtc = totals[AMOUNT.totalTtc];
  if (!totalTtc) throw invalid('total TTC (I-180) absent');
  const linesHt = Money.sum(lines.map((l) => Money.fromString(l.ht)));
  const totalHt = totals[AMOUNT.totalHt] ?? linesHt.toString();

  // Internal consistency: HT + taxes + timbre = TTC, and the lines add up to the HT
  // unless invoice-level discounts or charges (InvoiceAlc) sit in between.
  const sumTaxes = Money.sum([...taxes, ...otherTaxes].map((t) => Money.fromString(t.amount)));
  const expected = Money.fromString(totalHt).add(sumTaxes).add(stamp);
  if (!expected.equals(Money.fromString(totalTtc))) {
    throw new TeifError(
      'TEIF_TOTALS_MISMATCH',
      `Les montants de la facture ne concordent pas : HT + taxes + timbre = ${expected.format()}, TTC indiqué ${Money.fromString(totalTtc).format()}`,
      { expected: expected.toString(), totalTtc },
    );
  }
  if (!child(body, 'InvoiceAlc') && !linesHt.equals(Money.fromString(totalHt))) {
    throw new TeifError(
      'TEIF_TOTALS_MISMATCH',
      `La somme des lignes (${linesHt.format()}) ne correspond pas au total HT (${Money.fromString(totalHt).format()})`,
      { linesHt: linesHt.toString(), totalHt },
    );
  }

  const ttn = child(root, 'RefTtnVal');
  const ttnRef = text(child(ttn, 'ReferenceTTN'));
  const ttnDates = asArray(child(ttn, 'ReferenceDate')?.DateText as Node[] | undefined);
  const referenceDate = teifDateTime(
    text(ttnDates.find((d) => attr(d, 'functionCode') === DATE_TTN) ?? ttnDates[0]),
  );
  const signature = root.Signature;
  const signingTime = signature ? text(findDeep(signature, 'SigningTime')) : null;
  return {
    version,
    documentType,
    number,
    date,
    supplier,
    buyer,
    lines,
    taxes,
    otherTaxes,
    stamp: stamp.toString(),
    totalHt,
    totalTtc,
    ttnRef,
    referenceDate,
    cev: pngBase64(text(child(ttn, 'ReferenceCEV'))),
    signed: 'Signature' in root,
    signingTime,
  };
}
