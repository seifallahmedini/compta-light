import type { Content, TableCell } from 'pdfmake';
import {
  Money,
  formatMf,
  type MonthTaxSummary,
  type TaxRow,
  type WithholdingRow,
} from '@compta/domain';
import {
  ledgerLayout,
  num,
  pdfAmount,
  pdfDate,
  reportDocument,
  th,
  type Company,
} from './layout.js';

const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

export const monthLabel = (month: string) => {
  const [y, m] = month.split('-');
  return `${MONTHS[Number(m) - 1]} ${y}`;
};

const heading = (text: string): Content => ({
  text,
  bold: true,
  fontSize: 10,
  margin: [0, 16, 0, 6],
});

const amt = (v: string) => pdfAmount(v, true);

function tvaTable(title: string, rows: TaxRow[]): Content[] {
  if (!rows.length) return [];
  const body: TableCell[][] = [[th(title), th('Base HT', true), th('TVA', true)]];
  for (const r of rows) body.push([r.label, num(amt(r.base)), num(amt(r.tax))]);
  return [
    {
      table: { headerRows: 1, widths: ['*', 90, 90], body },
      layout: ledgerLayout(-1),
      margin: [0, 0, 0, 6],
    },
  ];
}

function withholdingTable(rows: WithholdingRow[], total: string): Content {
  const body: TableCell[][] = [
    [th('Bénéficiaire'), th('Matricule fiscal'), th('Base TTC', true), th('Retenue', true)],
  ];
  for (const r of rows) {
    body.push([
      { text: r.label, style: 'classRow', colSpan: 2, margin: [0, 3, 0, 0] },
      {},
      num(amt(r.base), { style: 'classRow', margin: [0, 3, 0, 0] }),
      num(amt(r.amount), { style: 'classRow', margin: [0, 3, 0, 0] }),
    ]);
    for (const p of r.partners) {
      body.push([
        p.name ?? 'Sans tiers',
        { text: p.mf ? formatMf(p.mf) : '', style: 'muted' },
        num(amt(p.base)),
        num(amt(p.amount)),
      ]);
    }
  }
  const totalRow = body.length;
  body.push([
    { text: 'Total', colSpan: 3, style: 'total' },
    {},
    {},
    num(amt(total), { style: 'total' }),
  ]);
  return {
    table: { headerRows: 1, dontBreakRows: true, widths: ['*', 100, 80, 80], body },
    layout: ledgerLayout(totalRow),
  };
}

export function taxSummaryPdf(company: Company, m: MonthTaxSummary) {
  const s = m.summary;
  const locked = m.period?.status === 'locked';
  const due = s.tva.due !== '0.000';

  const status: Content = {
    text: locked
      ? `Mois clôturé le ${pdfDate(m.period!.lockedAt!.slice(0, 10))} : montants déclarés.`
      : `Mois ouvert : montants provisoires${m.draftCount ? `, ${m.draftCount} brouillon(s) non inclus` : ''}.`,
    style: 'muted',
    margin: [0, 0, 0, 10],
  };

  const key: TableCell[][] = [
    ['TVA collectée', num(amt(s.tva.collectedTotal))],
    ['TVA déductible', num(amt(s.tva.deductibleTotal))],
    [
      m.previousCreditMonth
        ? `Crédit de TVA reporté (${monthLabel(m.previousCreditMonth)})`
        : 'Crédit de TVA reporté',
      num(amt(s.tva.previousCredit)),
    ],
    [
      { text: due ? 'TVA à payer' : 'Crédit de TVA à reporter', style: 'total' },
      num(amt(due ? s.tva.due : s.tva.newCredit), { style: 'total' }),
    ],
    ['Retenues à la source à reverser', num(amt(s.withholding.withheldTotal))],
    ['Droit de timbre collecté', num(amt(s.stampDuty))],
    [
      { text: 'Total à payer', style: 'total' },
      num(
        amt(
          Money.sum(
            [s.tva.due, s.withholding.withheldTotal, s.stampDuty].map((v) => Money.fromString(v)),
          ).toString(),
        ),
        { style: 'total' },
      ),
    ],
  ];

  const warnings: Content[] = s.warnings.map((w) => ({
    text:
      w.code === 'UNTAGGED_TVA'
        ? `Attention : ${w.lines} ligne(s) de TVA sans taux (${pdfAmount(w.amount, true)}) ne sont pas dans ce récapitulatif.`
        : `Attention : la TVA ${w.taxCode} (${pdfAmount(w.actual, true)}) ne correspond pas à base × taux (${pdfAmount(w.expected, true)}).`,
    color: '#9A3412',
    margin: [0, 0, 0, 4],
  }));

  const content: Content[] = [
    status,
    ...warnings,
    heading('Prêt à déclarer'),
    {
      table: { widths: ['*', 110], body: key },
      layout: ledgerLayout(6),
    },
    heading('TVA collectée'),
    ...(s.tva.collected.length
      ? tvaTable('Taux', s.tva.collected)
      : [{ text: 'Aucune vente taxable ce mois.', style: 'muted' } as Content]),
    heading('TVA déductible'),
    ...tvaTable('Biens et services', s.tva.deductible),
    ...tvaTable('Immobilisations', s.tva.deductibleFixedAssets),
    ...(s.tva.deductible.length + s.tva.deductibleFixedAssets.length
      ? []
      : [{ text: 'Aucun achat avec TVA ce mois.', style: 'muted' } as Content]),
    heading('Retenues à la source opérées'),
    s.withholding.withheld.length
      ? withholdingTable(s.withholding.withheld, s.withholding.withheldTotal)
      : { text: 'Aucune retenue ce mois.', style: 'muted' },
    ...(s.withholding.suffered.length
      ? [
          heading('Retenues subies (crédit d’impôt)'),
          withholdingTable(s.withholding.suffered, s.withholding.sufferedTotal),
        ]
      : []),
  ];

  return reportDocument({
    company,
    title: 'Récapitulatif TVA et retenues',
    subtitle: monthLabel(s.month),
    range: { from: s.from, to: s.to },
    content,
  });
}
