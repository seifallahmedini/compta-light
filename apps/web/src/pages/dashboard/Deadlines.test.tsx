import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Deadlines } from './Deadlines';

describe('Prochaines échéances', () => {
  it('W-361 the nearest deadline gets the countdown and the month track', () => {
    render(<Deadlines today="2026-12-05" />);
    const card = screen.getByRole('region', { name: 'Prochaines échéances' });
    const next = within(card).getByRole('heading', { name: 'Déclaration mensuelle de novembre' });
    expect(next).toBeInTheDocument();
    expect(within(card).getByText('23 jours')).toBeInTheDocument();
    expect(within(card).getByText('Date limite : lundi 28 décembre 2026')).toBeInTheDocument();
    expect(card.querySelector('.track')).not.toBeNull();
  });

  it('W-362 the next four follow with their date', () => {
    render(<Deadlines today="2026-12-05" />);
    const list = screen.getByRole('list', { name: 'Échéances suivantes' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'Déclaration mensuelle de décembre28/01/2027',
      'Déclaration mensuelle de janvier28/02/2027',
      'Déclaration de l’IS 202625/03/2027',
      'Déclaration mensuelle de février28/03/2027',
    ]);
    expect(screen.getByText(/vérifiez-les sur le site des impôts/)).toBeInTheDocument();
  });

  it('W-363 five days or less: marked urgent', () => {
    const { rerender } = render(<Deadlines today="2026-12-23" />);
    expect(screen.getByRole('region', { name: 'Prochaines échéances' })).toHaveAttribute(
      'data-urgent',
    );
    expect(screen.getByText('Échéance proche')).toBeInTheDocument();
    rerender(<Deadlines today="2026-12-05" />);
    expect(screen.getByRole('region', { name: 'Prochaines échéances' })).not.toHaveAttribute(
      'data-urgent',
    );
  });
});
