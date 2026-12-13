import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { me, renderApp, useAccountantView } from '../../test/render';
import { busyDashboard } from './fixtures';

// The dashboard and the books are the accountant view (owners land on "Mon espace").
useAccountantView();

const handler =
  (setupDone: boolean) =>
  (url: string): { status: number; body?: unknown } => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
    const body: Record<string, unknown> = {
      '/auth/me': me,
      '/company': { id: 't1', name: 'TitanCore SUARL', matriculeFiscal: '1234567AMA000' },
      '/dashboard': busyDashboard,
      '/fiscal-years': setupDone ? [{ id: 'y', year: 2026, periods: [] }] : [],
      '/entries': setupDone ? [{ id: 'e1' }] : [],
      '/members': {
        members: setupDone ? [{ userId: 'u1' }, { userId: 'u2' }] : [{ userId: 'u1' }],
        invitations: [],
      },
      '/settings/system-accounts': [],
    };
    return path in body
      ? { status: 200, body: body[path] }
      : { status: 404, body: { status: 404 } };
  };

const sectionOrder = () =>
  Array.from(document.querySelectorAll('.dash-main > section')).map((s) =>
    s.getAttribute('aria-labelledby'),
  );

describe('dashboard layout', () => {
  it('W-371 once set up, the checklist folds to one line and can be reopened', async () => {
    renderApp('/', handler(true));
    const folded = await screen.findByRole('region', { name: 'Mise en place terminée' });
    expect(within(folded).queryByRole('list')).toBeNull();
    expect(sectionOrder()[0]).toBe('todo-title');
    const user = userEvent.setup();
    const reopen = within(folded).getByRole('button', { name: 'Revoir les étapes' });
    expect(reopen).toHaveAttribute('aria-expanded', 'false');
    await user.click(reopen);
    expect(reopen).toHaveAttribute('aria-expanded', 'true');
    expect(within(folded).getAllByRole('listitem')).toHaveLength(5);
  });

  it('W-372 while steps are left, the checklist comes first, open', async () => {
    renderApp('/', handler(false));
    await screen.findByRole('list', { name: 'À traiter' });
    expect(
      screen.getByRole('region', { name: 'Mettez en place votre comptabilité' }),
    ).toBeInTheDocument();
    expect(sectionOrder()).toEqual(['onboarding-title', 'todo-title']);
    expect(screen.queryByText('Mise en place terminée')).toBeNull();
  });
});
