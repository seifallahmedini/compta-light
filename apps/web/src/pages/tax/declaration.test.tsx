import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { MonthTaxSummary, TaxSummary } from '@compta/domain';
import { me, renderApp } from '../../test/render';
import { dueDateOf, monthLabel, shiftMonth } from './queries';

const summary = (over: Partial<TaxSummary['tva']> = {}): TaxSummary => ({
  month: '2027-03',
  from: '2027-03-01',
  to: '2027-03-31',
  tva: {
    collected: [
      { code: 'TVA19', label: 'TVA 19 %', rateBp: 1900, base: '2000.000', tax: '380.000' },
      { code: 'EXO', label: 'Exonéré', rateBp: 0, base: '15000.000', tax: '0.000' },
    ],
    collectedTotal: '380.000',
    deductible: [
      { code: 'TVA19', label: 'TVA 19 %', rateBp: 1900, base: '500.000', tax: '95.000' },
    ],
    deductibleFixedAssets: [],
    deductibleTotal: '95.000',
    previousCredit: '0.000',
    net: '285.000',
    due: '285.000',
    newCredit: '0.000',
    ...over,
  },
  withholding: {
    withheld: [
      {
        code: 'RS_HON_3',
        label: 'Honoraires 3 %',
        rateBp: 300,
        base: '1190.000',
        amount: '35.700',
        partners: [
          {
            partnerId: 'p1',
            name: 'Cabinet Amri',
            mf: '1234567AAP000',
            base: '1190.000',
            amount: '35.700',
          },
        ],
      },
    ],
    withheldTotal: '35.700',
    suffered: [],
    sufferedTotal: '0.000',
  },
  stampDuty: '2.000',
  warnings: [],
});

const month = (s: TaxSummary, extra: Partial<MonthTaxSummary> = {}): MonthTaxSummary => ({
  summary: s,
  previousCreditMonth: null,
  draftCount: 0,
  period: { id: 'p3', status: 'open', lockedAt: null, lockedBy: null },
  ...extra,
});

function setup(data: MonthTaxSummary, onLock?: () => { status: number; body?: unknown }) {
  return renderApp('/declaration?mois=2027-03', (url, init) => {
    if (url.endsWith('/auth/me')) return { status: 200, body: me };
    if (url.includes('/tax/summary')) return { status: 200, body: data };
    if (url.includes('/periods/p3/lock') && init?.method === 'POST')
      return onLock?.() ?? { status: 200, body: data.summary };
    if (url.includes('/fiscal-years')) return { status: 200, body: [] };
    return { status: 404, body: { status: 404 } };
  });
}

describe('monthly declaration', () => {
  it('W-029-01 shows TVA due, the total to pay and copies a figure', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    setup(month(summary(), { draftCount: 1 }));

    const panel = await screen.findByRole('region', { name: 'Prêt à déclarer' });
    expect(within(panel).getByText('TVA à payer')).toBeInTheDocument();
    expect(within(panel).queryByText('Crédit de TVA à reporter')).toBeNull();
    // 285 + 35,700 + 2 = 322,700
    expect(within(panel).getByText('322,700')).toBeInTheDocument();
    expect(screen.getByText(/1 brouillon daté de ce mois/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voir les brouillons' })).toHaveAttribute(
      'href',
      '/ecritures?statut=brouillon',
    );

    await userEvent.click(within(panel).getByRole('button', { name: 'Copier TVA à payer' }));
    expect(writeText).toHaveBeenCalledWith('285,000');
    expect(await screen.findByText('Copié : 285,000')).toBeInTheDocument();

    // The withholding table lists the partner with a readable MF.
    expect(screen.getByText('Cabinet Amri')).toBeInTheDocument();
    expect(screen.getByText('1234567A/A/P/000')).toBeInTheDocument();
  });

  it('shows a credit to carry forward instead of TVA due', async () => {
    setup(
      month(
        summary({ net: '-150.000', due: '0.000', newCredit: '150.000', previousCredit: '50.000' }),
        {
          previousCreditMonth: '2027-02',
        },
      ),
    );
    const panel = await screen.findByRole('region', { name: 'Prêt à déclarer' });
    expect(within(panel).getByText('Crédit de TVA à reporter')).toBeInTheDocument();
    expect(within(panel).getByText('Crédit reporté de février 2027')).toBeInTheDocument();
    expect(within(panel).getByText(/Le crédit de 150,000 DT sera repris/)).toBeInTheDocument();
  });

  it('explains why a month cannot be locked yet', async () => {
    setup(month(summary(), { draftCount: 2 }), () => ({
      status: 409,
      body: {
        status: 409,
        code: 'DRAFTS_IN_PERIOD',
        title:
          '2 brouillons sont datés de ce mois : comptabilisez-les ou supprimez-les avant de clôturer',
        details: { drafts: [] },
      },
    }));
    await userEvent.click(await screen.findByRole('button', { name: 'Clôturer mars' }));
    const dialog = screen.getByRole('dialog', { name: 'Clôturer mars 2027 ?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Clôturer le mois' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('2 brouillons');
  });

  it('a locked month offers reopening to the owner only, with a reason', async () => {
    setup(
      month(summary(), {
        period: { id: 'p3', status: 'locked', lockedAt: '2027-04-10T09:00:00Z', lockedBy: 'u1' },
      }),
    );
    expect(
      await screen.findByText(/Clôturé le 10 avril 2027 : montants déclarés par vous/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clôturer mars' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Rouvrir le mois' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Rouvrir le mois' }));
    await waitFor(() =>
      expect(
        within(dialog).getByText('Indiquez pourquoi le mois est rouvert.'),
      ).toBeInTheDocument(),
    );
  });

  it('month helpers', () => {
    expect(monthLabel('2027-03')).toBe('mars 2027');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(shiftMonth('2027-12', 1)).toBe('2028-01');
    expect(dueDateOf('2027-12').toDateString()).toBe(new Date(2028, 0, 28).toDateString());
  });
});
