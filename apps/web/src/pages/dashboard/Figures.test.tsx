import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { quietDashboard } from './fixtures';
import { Figures } from './Figures';

const roles = { CLIENTS: 'acc-411', SUPPLIERS: 'acc-401', CASH: 'acc-541' };
const show = (d = quietDashboard) =>
  render(
    <MemoryRouter>
      <Figures dashboard={d} roles={roles} />
    </MemoryRouter>,
  );
const figure = (name: string) => screen.getByRole('link', { name: new RegExp(`^${name}`) });

describe('dashboard figures', () => {
  it('W-351 five figures, as book balances on today’s date', () => {
    show();
    const group = screen.getByRole('region', { name: 'Chiffres clés' });
    expect(within(group).getAllByRole('link')).toHaveLength(5);
    expect(figure('Banque')).toHaveTextContent('12 450,300');
    expect(figure('Banque')).toHaveTextContent('Solde comptable au 05/12/2026');
    expect(figure('Caisse')).toHaveTextContent('310,000');
    expect(figure('Clients')).toHaveTextContent('4 766,000');
    expect(figure('Fournisseurs')).toHaveTextContent('1 190,000');
    expect(figure('À payer le 28/12')).toHaveTextContent('609,700');
    expect(figure('À payer le 28/12')).toHaveTextContent('TVA, retenues et timbre de novembre');
  });

  it('W-352 a VAT credit shows as a credit', () => {
    show({
      ...quietDashboard,
      figures: {
        ...quietDashboard.figures,
        taxes: {
          tvaDue: '0.000',
          tvaCredit: '190.000',
          withheld: '35.700',
          stampDuty: '0.000',
          toPay: '35.700',
        },
      },
    });
    expect(figure('Crédit de TVA')).toHaveTextContent('190,000');
    expect(figure('Crédit de TVA')).toHaveTextContent('35,700 à payer le 28/12');
    expect(screen.queryByRole('link', { name: /^À payer/ })).toBeNull();
  });

  it('W-353 an overdrawn bank shows a minus sign and says so; unmapped figures are hidden', () => {
    show({
      ...quietDashboard,
      figures: { ...quietDashboard.figures, bank: '-250.000', cash: null, taxes: null },
    });
    expect(figure('Banque')).toHaveTextContent('− 250,000');
    expect(figure('Banque')).toHaveTextContent('À découvert au 05/12/2026');
    expect(screen.queryByRole('link', { name: /^Caisse/ })).toBeNull();
    expect(screen.getAllByRole('link')).toHaveLength(3);
  });

  it('W-354 each figure opens its detail', () => {
    show();
    expect(figure('Banque')).toHaveAttribute('href', '/banque');
    expect(figure('Caisse')).toHaveAttribute('href', '/etats/grand-livre?compte=acc-541');
    expect(figure('Clients')).toHaveAttribute('href', '/etats/grand-livre?compte=acc-411');
    expect(figure('Fournisseurs')).toHaveAttribute('href', '/etats/grand-livre?compte=acc-401');
    expect(figure('À payer')).toHaveAttribute('href', '/declaration?mois=2026-11');
  });
});
