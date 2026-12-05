import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { me, renderApp } from '../../test/render';

describe('firm-only session', () => {
  it('W-477 a firm member with no client open lands on the portfolio', async () => {
    const firmOnly = {
      ...me,
      tenant: null,
      role: null,
      memberships: [],
      firm: { id: 'f1', name: 'Cabinet Ben Ali', role: 'admin' },
    };
    renderApp('/ecritures', (url) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
      if (path === '/auth/me') return { status: 200, body: firmOnly };
      if (path === '/firm/portfolio') return { status: 200, body: [] };
      if (path === '/firm')
        return {
          status: 200,
          body: { ...firmOnly.firm, members: [], clients: [], invitations: [] },
        };
      return { status: 409, body: { status: 409, code: 'NO_COMPANY' } };
    });
    expect(await screen.findByRole('heading', { name: 'Portefeuille' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Écritures' })).toBeNull();
  });
});
