import { renderPdf, type TDocumentDefinitions } from '../src/pdf/layout.js';

/**
 * Builds a made-up BIAT monthly statement as a real PDF, with the column layout of the
 * bank's documents (header words and positions). Coordinates are given like a PDF reader
 * reports them (origin bottom-left), converted for pdfmake (origin top-left).
 */
export interface FakeLine {
  date: string;
  label: string;
  ref: string;
  value: string;
  debit?: string;
  credit?: string;
}

const H = 841.89;
const FONT = 8;
const CHAR = 4.45; // average Helvetica 8 pt character width, for right-aligned amounts

export async function biatPdf(opts: {
  iban?: string;
  currency?: string;
  from?: string;
  to?: string;
  /** Date printed beside the opening balance (the last day of the previous month). */
  openingDate?: string;
  holder?: string;
  opening: string;
  closing: string;
  lines: FakeLine[];
}): Promise<Buffer> {
  const at = (text: string, x: number, y: number) => ({
    text,
    fontSize: FONT,
    absolutePosition: { x, y: H - y - FONT },
  });
  const right = (text: string, edge: number, y: number) => at(text, edge - text.length * CHAR, y);
  const content = [
    at('RELEVÉ DE COMPTE MENSUEL', 200, 770),
    at('Titulaire du compte', 390, 747),
    at(opts.holder ?? 'SOCIETE EXEMPLE SARL', 313, 731),
    at('Du:', 250, 732),
    at(opts.from ?? '01/03/2027', 261, 732),
    at('Au:', 250, 719),
    at(opts.to ?? '31/03/2027', 261, 719),
    at('N° de compte : 07 12 34567 8', 24, 710),
    at(`Devise : ${opts.currency ?? 'TND'}`, 24, 690),
    at(`IBAN : ${opts.iban ?? 'TN5908000000071234567812'}`, 24, 670),
    at('Date', 37, 598),
    at("Libellé de l'opération", 135, 598),
    at('Référence', 301, 598),
    at('Date de valeur', 380, 598),
    at('Débit', 463, 598),
    at('Crédit', 529, 598),
    at(opts.openingDate ?? '28/02/2027', 312, 581),
    at('Solde au', 253, 576),
    right(opts.opening, 570, 581),
    ...opts.lines.flatMap((l, i) => {
      const y = 559 - i * 12;
      return [
        at(l.date, 26, y),
        at(l.label, 74, y),
        at(l.ref, 273, y),
        at(l.value, 386, y),
        l.debit ? right(l.debit, 502, y) : right(l.credit!, 570, y),
      ];
    }),
    at('Totaux', 258, 108),
    at('Solde', 259, 86),
    right(opts.closing, 570, 91),
    at('www.biat.com.tn', 400, 12),
  ];
  const doc: TDocumentDefinitions = {
    pageSize: 'A4',
    pageMargins: [0, 0, 0, 0],
    content,
    defaultStyle: { font: 'Helvetica' },
  };
  return renderPdf(doc);
}
