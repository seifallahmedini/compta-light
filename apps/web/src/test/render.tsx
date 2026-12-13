import { QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { AppProviders } from '../AppProviders';
import { AppRoutes } from '../AppRoutes';
import { MemoryRouter } from 'react-router';

type Reply = { status: number; body?: unknown };
type Handler = (url: string, init?: RequestInit) => Reply | Promise<Reply>;

/** Stubs fetch with a route handler and renders the whole app at `path`. */
export function renderApp(path: string, handler: Handler) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const { status, body } = await handler(url, init);
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <MemoryRouter initialEntries={[path]}>
      <AppProviders queryClient={queryClient}>
        <AppRoutes />
      </AppProviders>
    </MemoryRouter>,
  );
  return { ...utils, fetchMock, queryClient };
}

export const me = {
  user: { id: 'u1', email: 'seif@titancore.tn', fullName: 'Seif Allah' },
  tenant: { id: 't1', name: 'TitanCore SUARL', matriculeFiscal: '1234567A/M/A/000' },
  role: 'owner',
  memberships: [{ tenantId: 't1', tenantName: 'TitanCore SUARL', role: 'owner' }],
  firm: null,
};

/**
 * Suites about the accountant's screens: start in the full (accountant) view. Owners land on
 * the owner space by default (owner-ai-assist, step 12).
 */
export function useAccountantView() {
  beforeEach(() => localStorage.setItem('compta-view', 'accountant'));
  afterEach(() => localStorage.removeItem('compta-view'));
}
