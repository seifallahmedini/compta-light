import { describe, expect, it } from 'vitest';
import type { MonthDetail } from '@compta/domain';
import { explainMonth } from './explainMonth';

const base = (over: Partial<MonthDetail> = {}): MonthDetail => ({
  month: '2026-11',
  closed: false,
  periodId: '00000000-0000-4000-8000-000000000001',
  checklist: {
    slots: {
      purchases: { state: 'ok', count: 3 },
      sales: { state: 'ok', count: 2 },
      certificates: { state: 'ok', count: 0 },
      statement: { state: 'ok', count: 1 },
    },
    blockers: { inbox: 0, drafts: 0, foreignWithoutDinar: 0 },
    gaps: [],
    ready: true,
  },
  inbox: [],
  certificates: [],
  statements: [],
  purchasesWithoutDocument: [],
  figures: {
    tvaCollected: '2000.000',
    tvaDeductible: '750.000',
    previousCredit: '0.000',
    tvaDue: '1250.000',
    newCredit: '0.000',
    rsToPay: '0.000',
    rsSuffered: '0.000',
    stampDuty: '1.000',
    totalToPay: '1251.000',
    provisional: false,
  },
  estimate: null,
  rs: { lines: [], certificates: [], orphanIds: [] },
  deadline: { dueDate: '2026-12-28', assumed: false, daysLeft: 15 },
  remoteDeclaration: false,
  ...over,
});
/** Amounts use a no-break space as thousands separator: compare with plain spaces. */
const plain = (xs: string[]) => xs.map((x) => x.replace(/\s/g, ' '));
const withFigures = (f: Partial<MonthDetail['figures']>) =>
  base({ figures: { ...base().figures, ...f } });

describe('explainMonth', () => {
  it('U-830 says the TVA to pay, the month and the date', () => {
    const [first] = plain(explainMonth(base()));
    expect(first).toBe('TVA à payer pour novembre : 1 250,000 DT, avant le 28 décembre 2026.');
  });

  it('U-831 a credit is carried to the next month', () => {
    const out = explainMonth(withFigures({ tvaDue: '0.000', newCredit: '400.000' }));
    expect(out[0]).toContain('crédit de 400,000 DT');
    expect(out[0]).toContain('reporté sur le mois suivant');
  });

  it('U-832 provisional figures say how many documents are left', () => {
    const d = base({
      figures: { ...base().figures, provisional: true },
      checklist: { ...base().checklist, blockers: { inbox: 1, drafts: 0, foreignWithoutDinar: 1 } },
    });
    expect(explainMonth(d)[0]).toBe('Chiffres provisoires : 2 documents sont encore à traiter.');
  });

  it('U-833 credits the certified retenue and names the customer without a certificate', () => {
    const line = (status: 'certified' | 'missing', partnerName: string, amount: string) => ({
      entryId: crypto.randomUUID(),
      status,
      partnerName,
      date: '2026-11-10',
      label: 'Facture',
      bookedAmount: amount,
      certificateIds: [],
    });
    const out = explainMonth(
      base({
        rs: {
          lines: [
            line('certified', 'Lac Informatique', '15.000'),
            line('missing', 'Atlas', '9.000'),
          ],
          certificates: [],
          orphanIds: [],
        },
      }),
    );
    expect(out.some((s) => s.includes('retenu 15,000 DT'))).toBe(true);
    expect(out.some((s) => s === 'Il manque le certificat de retenue de Atlas.')).toBe(true);
  });

  it('U-834 gives the next instalment and its date, then the year estimate', () => {
    const out = explainMonth(
      base({
        estimate: {
          tax: '16000.000',
          applied: 'IS',
          rsSuffered: '3000.000',
          nextInstalment: { dueDate: '2026-12-28', amount: '2400.000' },
        },
      }),
    );
    expect(plain(out)).toContain('Prochain acompte : 2 400,000 DT, avant le 28 décembre 2026.');
    expect(out.some((s) => s.startsWith('Impôt estimé pour l’année'))).toBe(true);
  });

  it('U-835 an assumed due date asks about the remote declaration', () => {
    const out = explainMonth(
      base({ deadline: { dueDate: '2026-12-28', assumed: true, daysLeft: 15 } }),
    );
    const last = out[out.length - 1]!;
    expect(last).toContain('28');
    expect(last).toContain('télédéclaration');
  });

  it('U-836 uses no accounting code in any sentence', () => {
    const out = [
      ...explainMonth(base({ deadline: { dueDate: '2026-12-28', assumed: true, daysLeft: 15 } })),
      ...explainMonth(withFigures({ tvaDue: '0.000', newCredit: '400.000', rsToPay: '12.000' })),
    ].join(' ');
    expect(out).not.toMatch(/\b\d{3,4}\b(?!,)\s*(?:-|:)/); // no account numbers
    expect(out).not.toMatch(/\bOD\b|TVA_|RS_|COLLECTED|DEDUCTIBLE/);
  });
});
