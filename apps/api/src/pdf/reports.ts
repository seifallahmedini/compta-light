import type { Content, TableCell } from 'pdfmake';
import type {
  GeneralLedger,
  JournalListing,
  TrialBalance,
  TrialBalanceAmounts,
} from '@compta/domain';
import {
  EMPTY_TEXT,
  ledgerLayout,
  num,
  pdfAmount,
  pdfBalance,
  pdfDate,
  reportDocument,
  th,
  type Company,
} from './layout.js';

const amounts = (a: TrialBalanceAmounts, style?: string): TableCell[] =>
  [a.openingDebit, a.openingCredit, a.debit, a.credit, a.closingDebit, a.closingCredit].map((v) =>
    num(pdfAmount(v), style ? { style } : {}),
  );

export function trialBalancePdf(company: Company, tb: TrialBalance) {
  const body: TableCell[][] = [
    [
      { text: '', colSpan: 2 },
      {},
      { text: 'Solde initial', style: 'th', colSpan: 2, alignment: 'center' },
      {},
      { text: 'Mouvements', style: 'th', colSpan: 2, alignment: 'center' },
      {},
      { text: 'Solde final', style: 'th', colSpan: 2, alignment: 'center' },
      {},
    ],
    [
      th('Compte'),
      th('Intitulé'),
      th('Débit', true),
      th('Crédit', true),
      th('Débit', true),
      th('Crédit', true),
      th('Débit', true),
      th('Crédit', true),
    ],
  ];
  for (const c of tb.classes) {
    body.push([
      {
        text: `Classe ${c.class} - ${c.label}`,
        style: 'classRow',
        colSpan: 8,
        margin: [0, 4, 0, 0],
      },
      ...Array.from({ length: 7 }, () => ({})),
    ]);
    for (const r of c.rows) body.push([r.code, r.label, ...amounts(r)]);
    body.push([
      { text: `Total classe ${c.class}`, colSpan: 2, style: 'subtotal' },
      { style: 'subtotal', text: '' },
      ...amounts(c.subtotal, 'subtotal'),
    ]);
  }
  const totalRow = body.length;
  body.push([
    { text: 'Total général', colSpan: 2, style: 'total' },
    {},
    ...amounts(tb.totals, 'total'),
  ]);

  const content: Content[] = tb.classes.length
    ? [
        {
          table: {
            headerRows: 2,
            dontBreakRows: true,
            widths: [44, '*', 62, 62, 62, 62, 62, 62],
            body,
          },
          layout: ledgerLayout(totalRow),
        },
      ]
    : [{ text: EMPTY_TEXT, style: 'empty' }];
  return reportDocument({
    company,
    title: 'Balance générale',
    range: tb,
    landscape: true,
    content,
  });
}

export function generalLedgerPdf(company: Company, gl: GeneralLedger) {
  const summary = !gl.account.isPostable;
  const lead = summary ? 5 : 4;
  const body: TableCell[][] = [
    [
      th('Date'),
      th('Jnl'),
      th('N° écriture'),
      ...(summary ? [th('Compte')] : []),
      th('Libellé'),
      th('Débit', true),
      th('Crédit', true),
      th('Solde', true),
    ],
    [
      { text: `Solde au ${pdfDate(gl.from)}`, colSpan: lead + 2, style: 'muted', italics: true },
      ...Array.from({ length: lead + 1 }, () => ({})),
      num(pdfBalance(gl.opening), { bold: true }),
    ],
  ];
  for (const l of gl.lines) {
    body.push([
      pdfDate(l.date),
      l.journalCode,
      { text: l.number, noWrap: true },
      ...(summary ? [l.accountCode] : []),
      l.label,
      num(pdfAmount(l.debit)),
      num(pdfAmount(l.credit)),
      num(pdfBalance(l.balance)),
    ]);
  }
  const totalRow = body.length;
  body.push([
    { text: 'Total et solde final', colSpan: lead, style: 'total' },
    ...Array.from({ length: lead - 1 }, () => ({})),
    num(pdfAmount(gl.totalDebit, true), { style: 'total' }),
    num(pdfAmount(gl.totalCredit, true), { style: 'total' }),
    num(pdfBalance(gl.closing), { style: 'total' }),
  ]);
  return reportDocument({
    company,
    title: 'Grand livre',
    subtitle: `Compte ${gl.account.code} - ${gl.account.label}${summary ? ' (avec sous-comptes)' : ''}`,
    range: gl,
    content: [
      {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: [44, 20, 62, ...(summary ? [40] : []), '*', 60, 60, 66],
          body,
        },
        layout: ledgerLayout(totalRow),
      },
    ],
  });
}

export function journalPdf(company: Company, jl: JournalListing) {
  const body: TableCell[][] = [
    [th('Compte'), th('Intitulé'), th('Libellé'), th('Débit', true), th('Crédit', true)],
  ];
  for (const e of jl.entries) {
    body.push([
      {
        text: [{ text: e.number, bold: true }, `   ${pdfDate(e.date)}   ${e.label}`],
        colSpan: 5,
        fillColor: '#F7F8FA',
      },
      {},
      {},
      {},
      {},
    ]);
    for (const l of e.lines) {
      body.push([
        l.accountCode,
        l.accountLabel,
        l.label ?? '',
        num(pdfAmount(l.debit)),
        num(pdfAmount(l.credit)),
      ]);
    }
  }
  const totalRow = body.length;
  body.push([
    { text: 'Total général', colSpan: 3, style: 'total' },
    {},
    {},
    num(pdfAmount(jl.totalDebit, true), { style: 'total' }),
    num(pdfAmount(jl.totalCredit, true), { style: 'total' }),
  ]);
  return reportDocument({
    company,
    title: 'Journal',
    subtitle: `${jl.journal.code} - ${jl.journal.label}`,
    range: jl,
    content: jl.entries.length
      ? [
          {
            table: { headerRows: 1, widths: [48, '*', '*', 66, 66], body },
            layout: ledgerLayout(totalRow),
          },
        ]
      : [{ text: EMPTY_TEXT, style: 'empty' }],
  });
}
