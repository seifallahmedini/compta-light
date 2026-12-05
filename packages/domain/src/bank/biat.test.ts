import { describe, expect, it } from 'vitest';
import { parseBiatStatement } from './biat.js';
import type { TextItem } from './types.js';

/**
 * Synthetic statements laid out like a BIAT "relevé de compte mensuel" (same columns and
 * header words as a real one), with made-up account details and amounts.
 */
const t = (str: string, x: number, y: number, page = 1, width = str.length * 4.4): TextItem => ({
  str,
  x,
  y,
  width,
  page,
});

function page(p: number, rows: TextItem[], opts: { header?: boolean } = {}): TextItem[] {
  const header = [
    t('RELEVÉ DE COMPTE MENSUEL', 200, 760, p),
    t('www.biat.com.tn', 400, 12, p),
    t('Date', 37, 598, p, 16),
    t("Libellé de l'opération", 135, 598, p, 72),
    t('Référence', 301, 598, p, 36),
    t('Date de valeur', 380, 598, p, 50),
    t('Débit', 463, 598, p, 19),
    t('Crédit', 529, 598, p, 22),
  ];
  const meta = [
    t('Du:', 250, 732, p, 11),
    t('01/03/2027', 261, 732, p, 33),
    t('Au:', 250, 719, p, 10),
    t('31/03/2027', 261, 719, p, 35),
    t('N° de compte : 07 12 34567 8', 24, 710, p, 92),
    t('Devise : TND', 24, 690, p, 43),
    t('RIB : 08000000071234567812', 24, 680, p, 99),
    t('IBAN : TN5908000000071234567812', 24, 670, p, 121),
    t('Titulaire du compte', 313, 745, p, 70),
    t('SOCIETE EXEMPLE SARL', 313, 731, p, 90),
  ];
  return [...(opts.header === false ? [] : meta), ...header, ...rows];
}

// Amounts are right-aligned: debit amounts end near x=502, credit amounts near x=570.
const debit = (s: string, y: number, p = 1) => t(s, 502 - s.length * 4.3, y, p, s.length * 4.3);
const credit = (s: string, y: number, p = 1) => t(s, 570 - s.length * 4.3, y, p, s.length * 4.3);
const op = (
  y: number,
  date: string,
  label: string,
  ref: string,
  value: string,
  amount: TextItem,
  p = 1,
) => [
  t(date, 26, y, p, 38),
  t(label, 74, y, p, 150),
  t(ref, 273, y, p, 62),
  t(value, 386, y, p, 38),
  amount,
];

const simple = () =>
  page(1, [
    t('31/02/2027', 312, 581, 1, 38),
    t('Solde au', 253, 576),
    credit('1 250,000', 581),
    ...op(
      559,
      '03/03/2027',
      'VIREMENT RECU ATELIER BEN SALAH',
      'FT27062000000001',
      '03/03/2027',
      credit('1 154,300', 559),
    ),
    ...op(
      547,
      '05/03/2027',
      'PRLV STEG FACTURE 0322',
      'PR27064000000002',
      '05/03/2027',
      debit('84,500', 547),
    ),
    ...op(
      535,
      '31/03/2027',
      'COMMISSION TENUE DE COMPTE',
      'CM27090000000003',
      '31/03/2027',
      debit('11,900', 535),
    ),
    t('Totaux', 258, 108),
    debit('96,400', 113),
    credit('2 404,300', 113),
    t('Solde', 259, 86),
    credit('2 307,900', 91),
  ]);

describe('BIAT statement', () => {
  it('reads the account, the period, both balances and every operation with its sign', () => {
    expect(parseBiatStatement(simple())).toEqual({
      bank: 'BIAT',
      accountNumber: '07 12 34567 8',
      currency: 'TND',
      rib: '08000000071234567812',
      iban: 'TN5908000000071234567812',
      periodFrom: '2027-03-01',
      periodTo: '2027-03-31',
      holder: 'SOCIETE EXEMPLE SARL',
      openingBalance: '1250.000',
      closingBalance: '2307.900',
      lines: [
        {
          date: '2027-03-03',
          valueDate: '2027-03-03',
          label: 'VIREMENT RECU ATELIER BEN SALAH',
          reference: 'FT27062000000001',
          amount: '1154.300',
        },
        {
          date: '2027-03-05',
          valueDate: '2027-03-05',
          label: 'PRLV STEG FACTURE 0322',
          reference: 'PR27064000000002',
          amount: '-84.500',
        },
        {
          date: '2027-03-31',
          valueDate: '2027-03-31',
          label: 'COMMISSION TENUE DE COMPTE',
          reference: 'CM27090000000003',
          amount: '-11.900',
        },
      ],
    });
  });

  it('keeps a short label that sits nearer the Date heading', () => {
    const items = page(1, [
      t('Solde au', 253, 576),
      credit('100,000', 581),
      t('19/03/2027', 26, 559, 1, 38),
      t('VENTE DEVISES', 74, 559, 1, 55),
      t('FX3', 273, 559, 1, 14),
      t('19/03/2027', 386, 559, 1, 38),
      credit('50,000', 559),
      t('Solde', 259, 86),
      credit('150,000', 91),
    ]);
    expect(parseBiatStatement(items).lines[0]).toMatchObject({
      label: 'VENTE DEVISES',
      reference: 'FX3',
    });
  });

  it('reads a foreign-currency account with two decimals', () => {
    const items = simple().map((i) =>
      i.str === 'Devise : TND' ? { ...i, str: 'Devise : USD' } : i,
    );
    expect(parseBiatStatement(items).currency).toBe('USD');
  });

  it('joins a label that wraps onto a second row', () => {
    const items = page(1, [
      t('Solde au', 253, 576),
      credit('100,000', 581),
      ...op(
        559,
        '03/03/2027',
        'VIREMENT RECU DE SOCIETE DAR EL',
        'FT1',
        '03/03/2027',
        credit('50,000', 559),
      ),
      t('KITAB FACTURE F-2027-118', 74, 550, 1, 110),
      t('Solde', 259, 86),
      credit('150,000', 91),
    ]);
    expect(parseBiatStatement(items).lines[0]!.label).toBe(
      'VIREMENT RECU DE SOCIETE DAR EL KITAB FACTURE F-2027-118',
    );
  });

  it('reads operations over several pages, with the header repeated', () => {
    const items = [
      ...page(1, [
        t('Solde au', 253, 576),
        credit('100,000', 581),
        ...op(559, '03/03/2027', 'VERSEMENT ESPECES', 'VE1', '03/03/2027', credit('20,000', 559)),
      ]),
      ...page(
        2,
        [
          ...op(
            559,
            '10/03/2027',
            'CHEQUE 0000123',
            'CH2',
            '10/03/2027',
            debit('70,000', 559, 2),
            2,
          ),
          t('Totaux', 258, 108, 2),
          t('Solde', 259, 86, 2),
          credit('50,000', 91, 2),
        ],
        { header: false },
      ),
    ];
    const s = parseBiatStatement(items);
    expect(s.lines.map((l) => l.amount)).toEqual(['20.000', '-70.000']);
    expect(s.closingBalance).toBe('50.000');
  });

  it('an overdrawn account has its balances in the debit column', () => {
    const items = page(1, [
      t('Solde au', 253, 576),
      debit('40,000', 581),
      ...op(559, '03/03/2027', 'VIREMENT RECU', 'FT1', '03/03/2027', credit('100,000', 559)),
      t('Solde', 259, 86),
      credit('60,000', 91),
    ]);
    expect(parseBiatStatement(items)).toMatchObject({
      openingBalance: '-40.000',
      closingBalance: '60.000',
    });
  });

  it('refuses a statement whose operations do not lead to the printed balance', () => {
    const items = simple().map((i) => (i.str === '84,500' ? { ...i, str: '84,600' } : i));
    expect(() => parseBiatStatement(items)).toThrowError(
      expect.objectContaining({ code: 'BANK_BALANCE_MISMATCH' }),
    );
  });

  it('refuses a document that is not a BIAT statement', () => {
    expect(() => parseBiatStatement([t('FACTURE', 10, 10)])).toThrowError(
      expect.objectContaining({ code: 'BANK_UNKNOWN_FORMAT' }),
    );
  });
});
