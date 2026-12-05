import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Modal } from './Modal';

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Ouvrir
      </button>
      <button type="button">Derrière</button>
      {open && (
        <Modal title="Titre" text="Texte" onClose={() => setOpen(false)}>
          <input aria-label="Champ" autoFocus />
          <button type="button">Valider</button>
        </Modal>
      )}
    </>
  );
}

describe('Modal (review fix)', () => {
  it('keeps Tab inside, closes on Escape and gives focus back to the opener', async () => {
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Ouvrir' });
    await userEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Titre' });
    expect(screen.getByLabelText('Champ')).toHaveFocus();

    // Champ → Valider → Fermer (close) → back to Champ, never "Derrière".
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });
});
