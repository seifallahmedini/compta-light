import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { PasswordField, passwordStrength } from './PasswordField';

function Harness({ showStrength }: { showStrength?: boolean }) {
  const [value, setValue] = useState('');
  return (
    <PasswordField
      label="Mot de passe"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      showStrength={showStrength}
    />
  );
}

describe('PasswordField', () => {
  it('toggles password visibility', async () => {
    render(<Harness />);
    const input = screen.getByLabelText('Mot de passe');
    expect(input).toHaveAttribute('type', 'password');
    await userEvent.click(screen.getByRole('button', { name: 'Afficher le mot de passe' }));
    expect(input).toHaveAttribute('type', 'text');
    await userEvent.click(screen.getByRole('button', { name: 'Masquer le mot de passe' }));
    expect(input).toHaveAttribute('type', 'password');
  });

  it('shows the strength as the user types', async () => {
    render(<Harness showStrength />);
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'court');
    expect(screen.getByText('Trop court')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Mot de passe'), '-mais-plus-long');
    expect(screen.getByText('Correct')).toBeInTheDocument();
  });

  it('rates passwords', () => {
    expect(passwordStrength('')).toBe('empty');
    expect(passwordStrength('abc')).toBe('weak');
    expect(passwordStrength('abcdefghij')).toBe('ok');
    expect(passwordStrength('Cheval-Batterie-7')).toBe('strong');
  });
});
