import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Me } from '@compta/domain';
import { initials, UserMenu } from './UserMenu';

const me: Me = {
  user: { id: 'u1', email: 'seif@titancore.tn', fullName: 'Seif Allah' },
  tenant: { id: 't1', name: 'TitanCore SUARL', matriculeFiscal: 'X' },
  role: 'owner',
  memberships: [],
  firm: null,
};

describe('UserMenu', () => {
  it('opens, shows the account, signs out and closes on Escape', async () => {
    const onLogout = vi.fn();
    render(<UserMenu me={me} onLogout={onLogout} />);
    const button = screen.getByRole('button', { name: 'Mon compte' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('seif@titancore.tn')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }));
    expect(onLogout).toHaveBeenCalled();
  });

  it('builds initials from the name or the email', () => {
    expect(initials(me)).toBe('SA');
    expect(initials({ ...me, user: { ...me.user, fullName: null } })).toBe('ST');
  });
});
