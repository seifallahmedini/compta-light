import { describe, expect, it } from 'vitest';
import type { YearEndForecastView } from '@compta/domain';
import { explainForecast, nextActions } from './explainForecast';

const base = (over: Partial<YearEndForecastView> = {}): YearEndForecastView => ({
  yearStart: '2026-01-01',
  yearEnd: '2026-12-31',
  today: '2026-10-01',
  elapsedDays: 274,
  yearDays: 365,
  projected: true,
  projectionNote: null,
  turnoverHt: '100000.000',
  turnoverTtc: '119000.000',
  revenue: '100000.000',
  expenses: '20000.000',
  result: '80000.000',
  is: '16000.000',
  minimumTax: '500.000',
  taxDue: '16000.000',
  applied: 'IS',
  css: '2400.000',
  rsSuffered: '3000.000',
  instalmentsPaid: '2400.000',
  instalmentCredit: '7200.000',
  previousIs: '8000.000',
  instalments: [
    { dueDate: '2026-06-28', amount: '2400.000', status: 'paid' },
    { dueDate: '2026-09-28', amount: '2400.000', status: 'overdue' },
    { dueDate: '2026-12-28', amount: '2400.000', status: 'due' },
  ],
  balance: '8200.000',
  balanceDueDate: '2027-03-25',
  toSetAside: { instalments: '4800.000', balance: '8200.000', tva: '0.000', total: '13000.000' },
  rules: [],
  fiscalYearId: 'fy',
  ...over,
});

describe('explainForecast', () => {
  it('W-718 a profit: the projected profit, IS applies, the balance and its date', () => {
    const text = explainForecast(base()).join(' ');
    expect(text).toContain('votre bénéfice projeté au 31 décembre est de 80 000,000 DT');
    expect(text).toContain(
      'L’impôt sur les sociétés (16 000,000 DT) est plus élevé que l’impôt minimum (500,000 DT)',
    );
    expect(text).toContain('3 000,000 DT retenus à la source par vos clients');
    expect(text).toContain('7 200,000 DT d’acomptes');
    expect(text).toContain('Il resterait 8 200,000 DT à payer avant le 25 mars 2027.');
  });

  it('W-719 a loss: the minimum tax', () => {
    const text = explainForecast(
      base({
        result: '-5000.000',
        is: '0.000',
        minimumTax: '600.000',
        taxDue: '600.000',
        applied: 'MINIMUM',
      }),
    ).join(' ');
    expect(text).toContain('une perte de 5 000,000 DT');
    expect(text).toContain('c’est l’impôt minimum (600,000 DT) que vous payez');
  });

  it('W-720 a surplus: nothing left to pay', () => {
    const text = explainForecast(base({ balance: '-1500.000' })).join(' ');
    expect(text).toContain('un excédent de 1 500,000 DT en votre faveur');
    expect(text).not.toContain('Il resterait');
  });

  it('W-722 too early to project', () => {
    const text = explainForecast(
      base({ projected: false, projectionNote: 'TOO_EARLY', today: '2026-01-10' }),
    ).join(' ');
    expect(text).toContain('Moins de 30 jours écoulés');
    expect(text).toContain('À ce jour, votre bénéfice est de');
  });
});

describe('nextActions', () => {
  it('W-721 overdue instalment first, then the next one, missing documents, last year’s tax', () => {
    const actions = nextActions(base(), 3).map((a) => a.text);
    expect(actions[0]).toBe('Payer l’acompte n° 2 de 2 400,000 DT, échu le 28 septembre 2026');
    expect(actions[1]).toBe('Prévoir l’acompte n° 3 de 2 400,000 DT avant le 28 décembre 2026');
    expect(actions[2]).toBe('Ajouter les 3 justificatifs manquants');
    const first = nextActions(base({ previousIs: null, instalments: [] }), 0).map((a) => a.text);
    expect(first).toEqual(['Indiquer l’impôt de l’an dernier, pour calculer les acomptes']);
    expect(nextActions(base({ instalments: [], previousIs: '1' }), 0)).toEqual([]);
  });
});
