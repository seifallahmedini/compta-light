import {
  csvAmount as a,
  toCsv,
  type GeneralLedger,
  type JournalListing,
  type TrialBalance,
} from '@compta/domain';

const date = (iso: string) => iso.split('-').reverse().join('/');

export function trialBalanceCsv(tb: TrialBalance): string {
  const rows = tb.classes.flatMap((c) => [
    ...c.rows.map((r) => [
      r.code,
      r.label,
      a(r.openingDebit),
      a(r.openingCredit),
      a(r.debit),
      a(r.credit),
      a(r.closingDebit),
      a(r.closingCredit),
    ]),
  ]);
  const t = tb.totals;
  rows.push([
    '',
    'Total',
    a(t.openingDebit),
    a(t.openingCredit),
    a(t.debit),
    a(t.credit),
    a(t.closingDebit),
    a(t.closingCredit),
  ]);
  return toCsv(
    [
      'Compte',
      'Libellé',
      'Solde initial débit',
      'Solde initial crédit',
      'Mouvements débit',
      'Mouvements crédit',
      'Solde final débit',
      'Solde final crédit',
    ],
    rows,
  );
}

export function generalLedgerCsv(gl: GeneralLedger): string {
  return toCsv(
    ['Date', 'Journal', 'N° écriture', 'Compte', 'Libellé', 'Débit', 'Crédit', 'Solde'],
    [
      ['', '', '', gl.account.code, 'Solde initial', '', '', a(gl.opening)],
      ...gl.lines.map((l) => [
        date(l.date),
        l.journalCode,
        l.number,
        l.accountCode,
        l.label,
        a(l.debit),
        a(l.credit),
        a(l.balance),
      ]),
      ['', '', '', gl.account.code, 'Total', a(gl.totalDebit), a(gl.totalCredit), a(gl.closing)],
    ],
  );
}

export function journalCsv(jl: JournalListing): string {
  return toCsv(
    [
      'N° écriture',
      'Date',
      'Libellé écriture',
      'Compte',
      'Intitulé du compte',
      'Libellé ligne',
      'Débit',
      'Crédit',
    ],
    [
      ...jl.entries.flatMap((e) =>
        e.lines.map((l) => [
          e.number,
          date(e.date),
          e.label,
          l.accountCode,
          l.accountLabel,
          l.label ?? '',
          a(l.debit),
          a(l.credit),
        ]),
      ),
      ['', '', 'Total', '', '', '', a(jl.totalDebit), a(jl.totalCredit)],
    ],
  );
}
