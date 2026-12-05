import pdfmake from 'pdfmake';
import type { Content, CustomTableLayout, TableCell } from 'pdfmake';
import { Money } from '@compta/domain';

// The standard PDF fonts cover French (WinAnsi), so no font files ship with the API.
pdfmake.setFonts({
  Helvetica: {
    normal: 'Helvetica',
    bold: 'Helvetica-Bold',
    italics: 'Helvetica-Oblique',
    bolditalics: 'Helvetica-BoldOblique',
  },
});
// Report documents never load images or fonts from URLs or from the server's disk.
const policies = pdfmake as unknown as {
  setUrlAccessPolicy: (fn: () => boolean) => void;
  setLocalAccessPolicy: (fn: (path: string) => boolean) => void;
};
const STANDARD_FONTS = new Set([
  'Helvetica',
  'Helvetica-Bold',
  'Helvetica-Oblique',
  'Helvetica-BoldOblique',
]);
policies.setUrlAccessPolicy(() => false);
// The standard PDF fonts are looked up by name through the same check: allow only those.
policies.setLocalAccessPolicy((path) => STANDARD_FONTS.has(path));

export type TDocumentDefinitions = Parameters<typeof pdfmake.createPdf>[0];

export interface Company {
  name: string;
  matriculeFiscal: string;
}

const INK = '#16191F';
const MUTED = '#5B6472';
const RULE = '#C9CED6';
const SHADE = '#F1F3F6';

export const pdfDate = (iso: string) => iso.split('-').reverse().join('/');

/** Amount for print: "1 190,000", blank for null or zero. */
export function pdfAmount(value: string | null | undefined, keepZero = false): string {
  if (!value) return keepZero ? '0,000' : '';
  const m = Money.fromString(value);
  if (m.isZero() && !keepZero) return '';
  return m.format().replace(/ DT$/, '');
}

/** Signed balance as "1 190,000 D" / "C". */
export function pdfBalance(signed: string): string {
  const m = Money.fromString(signed);
  if (m.isZero()) return '0,000';
  return `${pdfAmount(m.abs().toString())} ${m.isPositive() ? 'D' : 'C'}`;
}

export const num = (text: string, extra: Partial<Record<string, unknown>> = {}): TableCell => ({
  text,
  alignment: 'right',
  noWrap: true,
  ...extra,
});

/** Column header cell. */
export const th = (text: string, right = false): TableCell => ({
  text,
  style: 'th',
  alignment: right ? 'right' : 'left',
});

/** Thin horizontal rules, a heavier rule above the totals row, no vertical lines. */
export function ledgerLayout(totalRow: number): CustomTableLayout {
  return {
    hLineWidth: (i, node) =>
      i === totalRow ? 1.2 : i === 0 || i === node.table.body.length ? 0 : 0.4,
    hLineColor: (i) => (i === totalRow ? INK : RULE),
    vLineWidth: () => 0,
    paddingTop: () => 3.5,
    paddingBottom: () => 3.5,
    paddingLeft: () => 4,
    paddingRight: () => 4,
    fillColor: (row, node) => (row < (node.table.headerRows ?? 0) ? SHADE : null),
  };
}

interface DocOptions {
  company: Company;
  title: string;
  subtitle?: string;
  range: { from: string; to: string };
  landscape?: boolean;
  content: Content[];
}

/** Every report page: company, matricule fiscal and period on top; page x / y at the bottom. */
export function reportDocument({
  company,
  title,
  subtitle,
  range,
  landscape,
  content,
}: DocOptions) {
  const printed = new Date().toISOString().slice(0, 10);
  const doc: TDocumentDefinitions = {
    pageSize: 'A4',
    pageOrientation: landscape ? 'landscape' : 'portrait',
    pageMargins: [36, 86, 36, 40],
    info: { title: `${title} - ${company.name}`, creator: 'Compta-light' },
    defaultStyle: { font: 'Helvetica', fontSize: 8, color: INK, lineHeight: 1.1 },
    header: () => ({
      margin: [36, 26, 36, 0],
      columns: [
        {
          width: '*',
          stack: [
            { text: company.name, bold: true, fontSize: 10 },
            {
              text: `Matricule fiscal : ${company.matriculeFiscal}`,
              color: MUTED,
              margin: [0, 2, 0, 0],
            },
          ],
        },
        {
          width: 'auto',
          alignment: 'right',
          stack: [
            { text: title, bold: true, fontSize: 13 },
            ...(subtitle
              ? [{ text: subtitle, margin: [0, 2, 0, 0] as [number, number, number, number] }]
              : []),
            {
              text: `Période du ${pdfDate(range.from)} au ${pdfDate(range.to)}`,
              color: MUTED,
              margin: [0, 2, 0, 0],
            },
          ],
        },
      ],
    }),
    footer: (page: number, pages: number) => ({
      margin: [36, 12, 36, 0],
      columns: [
        { text: `Édité le ${pdfDate(printed)} avec Compta-light`, color: MUTED, fontSize: 7 },
        { text: `Page ${page} / ${pages}`, alignment: 'right', color: MUTED, fontSize: 7 },
      ],
    }),
    content,
    styles: {
      th: { bold: true, color: MUTED, fontSize: 7 },
      classRow: { bold: true, fontSize: 8.5 },
      subtotal: { bold: true, fillColor: SHADE },
      total: { bold: true, fontSize: 8.5 },
      muted: { color: MUTED },
      empty: { color: MUTED, italics: true, margin: [0, 24, 0, 0] },
    },
  };
  return doc;
}

export async function renderPdf(doc: TDocumentDefinitions): Promise<Buffer> {
  return pdfmake.createPdf(doc).getBuffer();
}

export const EMPTY_TEXT = 'Aucune écriture comptabilisée sur cette période.';
