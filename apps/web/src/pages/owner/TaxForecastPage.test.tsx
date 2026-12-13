import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { YearEndForecastView } from '@compta/domain';
import { me, renderApp } from '../../test/render';

const rules = [
  { code: 'IS_RATE', label: 'Impôt sur les sociétés, taux général', kind: 'rate', rateBp: 2000 },
  { code: 'MINIMUM_TAX_RATE', label: 'Impôt minimum', kind: 'rate', rateBp: 20 },
  {
    code: 'MINIMUM_TAX_FLOOR',
    label: 'Impôt minimum, plancher',
    kind: 'amount',
    amount: '500.000',
  },
  { code: 'CSS_RATE', label: 'CSS', kind: 'rate', rateBp: 300 },
  { code: 'CSS_FLOOR', label: 'CSS, plancher', kind: 'amount', amount: '400.000' },
  { code: 'INSTALMENT_SHARE', label: 'Acompte', kind: 'rate', rateBp: 3000 },
].map((r) => ({
  source: 'https://example.test/source',
  validFrom: '2025-01-01',
  validTo: null,
  ...r,
}));

const forecast = (over: Partial<YearEndForecastView> = {}): YearEndForecastView => ({
  yearStart: '2027-01-01',
  yearEnd: '2027-12-31',
  today: '2027-10-01',
  elapsedDays: 274,
  yearDays: 365,
  projected: true,
  projectionNote: null,
  turnoverHt: '100000.000',
  turnoverTtc: '119000.000',
  revenue: '100000.000',
  expenses: '0.000',
  result: '100000.000',
  is: '20000.000',
  minimumTax: '500.000',
  taxDue: '20000.000',
  applied: 'IS',
  css: '3000.000',
  rsSuffered: '0.000',
  instalmentsPaid: '3000.000',
  instalmentCredit: '9000.000',
  previousIs: '10000.000',
  instalments: [
    { dueDate: '2027-06-28', amount: '3000.000', status: 'paid' },
    { dueDate: '2027-09-28', amount: '3000.000', status: 'overdue' },
    { dueDate: '2027-12-28', amount: '3000.000', status: 'due' },
  ],
  balance: '14000.000',
  balanceDueDate: '2028-03-25',
  toSetAside: {
    instalments: '6000.000',
    balance: '14000.000',
    tva: '1500.000',
    total: '21500.000',
  },
  rules: rules as YearEndForecastView['rules'],
  fiscalYearId: 'fy1',
  ...over,
});

function server(responses: { forecast: (project: boolean) => { status: number; body: unknown } }) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const handler = (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/auth/me')) return { status: 200, body: me };
    if (url.endsWith('/documents/missing')) return { status: 200, body: [] };
    const m = /\/owner\/forecast\?project=(true|false)/.exec(url);
    if (m) return responses.forecast(m[1] === 'true');
    if (url.endsWith('/fiscal-years/fy1/previous-is')) {
      return { status: 200, body: { id: 'fy1', previousIs: '5000.000' } };
    }
    return { status: 404, body: { status: 404 } };
  };
  return { handler, calls };
}

afterEach(() => localStorage.clear());

describe('Impôts page', () => {
  it('W-620 the amount to set aside is the sum of its listed parts', async () => {
    const { handler } = server({ forecast: () => ({ status: 200, body: forecast() }) });
    renderApp('/gerant/impots', handler);
    const block = await screen.findByRole('region', { name: 'À mettre de côté' });
    expect(within(block).getByText('21 500,000 DT')).toBeInTheDocument();
    expect(
      within(block).getByText('Acomptes provisionnels restants cette année'),
    ).toBeInTheDocument();
    expect(within(block).getByText('6 000,000 DT')).toBeInTheDocument();
    expect(
      within(block).getByText('Solde de l’impôt, à payer avant le 25 mars 2028'),
    ).toBeInTheDocument();
    expect(within(block).getByText('14 000,000 DT')).toBeInTheDocument();
    expect(within(block).getByText('1 500,000 DT')).toBeInTheDocument();
    expect(within(block).getByText(/vérifier avec votre comptable/)).toBeInTheDocument();
  });

  it('W-621 says which tax applies', async () => {
    const { handler } = server({
      forecast: () => ({
        status: 200,
        body: forecast({
          applied: 'MINIMUM',
          result: '-5000.000',
          is: '0.000',
          minimumTax: '600.000',
        }),
      }),
    });
    renderApp('/gerant/impots', handler);
    expect(await screen.findByText(/ici, l’impôt minimum/)).toBeInTheDocument();
    expect(screen.getByText('Résultat (Perte)')).toBeInTheDocument();
  });

  it('W-622 switching to "À ce jour" asks again without projection', async () => {
    const { handler, calls } = server({
      forecast: (project) => ({ status: 200, body: forecast({ projected: project }) }),
    });
    renderApp('/gerant/impots', handler);
    const user = userEvent.setup();
    await screen.findByRole('region', { name: 'À mettre de côté' });
    await user.click(screen.getByRole('radio', { name: 'À ce jour' }));
    await waitFor(() =>
      expect(calls.some((c) => c.url.includes('/owner/forecast?project=false'))).toBe(true),
    );
  });

  it('W-623 a first year has no instalments and asks for last year’s tax', async () => {
    const { handler, calls } = server({
      forecast: () => ({
        status: 200,
        body: forecast({ previousIs: null, instalments: [], instalmentsPaid: '0.000' }),
      }),
    });
    renderApp('/gerant/impots', handler);
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: 'Indiquer l’impôt de l’an dernier' }),
    );
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Montant de l’impôt'), '5000');
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer le montant' }));
    await waitFor(() =>
      expect(calls.find((c) => c.url.endsWith('/previous-is'))?.body).toEqual({
        previousIs: '5000.000',
      }),
    );
    expect(await screen.findByText('Montant enregistré')).toBeInTheDocument();
  });

  it('W-624 the rates used are listed with their source', async () => {
    const { handler } = server({ forecast: () => ({ status: 200, body: forecast() }) });
    renderApp('/gerant/impots', handler);
    const user = userEvent.setup();
    await user.click(await screen.findByText('Taux utilisés'));
    expect(screen.getByText('Impôt sur les sociétés, taux général')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Voir' })[0]).toHaveAttribute(
      'href',
      'https://example.test/source',
    );
    expect(screen.getAllByText('Payé').length).toBeGreaterThan(0);
    expect(screen.getByText('En retard')).toBeInTheDocument();
  });

  it('W-625 without a fiscal year, explains and links to opening one', async () => {
    const { handler } = server({
      forecast: () => ({
        status: 409,
        body: { status: 409, code: 'NO_FISCAL_YEAR', title: 'Aucun exercice' },
      }),
    });
    renderApp('/gerant/impots', handler);
    expect(
      await screen.findByText('Aucun exercice ouvert ne couvre la date du jour.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ouvrir l’exercice' })).toHaveAttribute(
      'href',
      '/exercices?ouvrir=1',
    );
  });
});

describe('Impôts page, in plain words', () => {
  it('W-723 explains the figure and lists what to do', async () => {
    const { handler } = server({ forecast: () => ({ status: 200, body: forecast() }) });
    renderApp('/gerant/impots', handler);
    const plain = await screen.findByRole('region', { name: 'En clair' });
    expect(plain).toHaveTextContent('Il resterait 14 000,000 DT à payer avant le 25 mars 2028.');
    const next = screen.getByRole('region', { name: 'Que faire maintenant' });
    expect(
      within(next).getByText('Payer l’acompte n° 2 de 3 000,000 DT, échu le 28 septembre 2027'),
    ).toBeInTheDocument();
  });
});
