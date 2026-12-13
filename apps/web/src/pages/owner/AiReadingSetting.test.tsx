import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { AiSettings } from '@compta/domain';
import { me, renderApp } from '../../test/render';

const accountant = {
  ...me,
  role: 'accountant',
  memberships: [{ tenantId: 't1', tenantName: 'TitanCore SUARL', role: 'accountant' }],
};

function server(who: object, settings: AiSettings) {
  const calls: { url: string; body: unknown }[] = [];
  let current = settings;
  const handler = (url: string, init?: RequestInit) => {
    if (url.endsWith('/auth/me')) return { status: 200, body: who };
    if (url.endsWith('/owner/ai-settings')) {
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { enabled: boolean };
        calls.push({ url, body });
        current = {
          ...current,
          enabled: body.enabled,
          enabledAt: body.enabled ? '2026-12-13T06:00:00.000Z' : null,
          enabledBy: body.enabled ? 'Seif Allah' : null,
        };
      }
      return { status: 200, body: current };
    }
    if (url.includes('/documents')) return { status: 200, body: [] };
    return { status: 404, body: { status: 404 } };
  };
  return { handler, calls };
}
const off: AiSettings = { available: true, enabled: false, enabledAt: null, enabledBy: null };

afterEach(() => localStorage.clear());

describe('automatic reading setting', () => {
  it('W-714 the dialog says what is sent, where, what happens to it, and how to stop', async () => {
    renderApp('/gerant/documents', server(me, off).handler);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Activer…' }));
    const dialog = screen.getByRole('dialog', { name: 'Activer la lecture automatique ?' });
    expect(within(dialog).getByText(/le fichier du document, rien d’autre/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Anthropic, aux États-Unis/)).toBeInTheDocument();
    expect(within(dialog).getByText(/n’est pas utilisé pour entraîner/)).toBeInTheDocument();
    expect(within(dialog).getByText(/désactiver la lecture à tout moment/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Pas maintenant' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('W-730 with a model on Azure, the dialog names Microsoft Azure, not Anthropic', async () => {
    renderApp('/gerant/documents', server(me, { ...off, provider: 'azure-openai' }).handler);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Activer…' }));
    const dialog = screen.getByRole('dialog', { name: 'Activer la lecture automatique ?' });
    expect(within(dialog).getByText(/Microsoft Azure, dans la région/)).toBeInTheDocument();
    expect(within(dialog).getByText(/jusqu’à 30 jours/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Anthropic/)).toBeNull();
  });

  it('W-812 the dialog names certificates and says bank statements are never read', async () => {
    for (const provider of ['anthropic', 'azure-openai'] as const) {
      const { unmount } = renderApp('/gerant/documents', server(me, { ...off, provider }).handler);
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Activer…' }));
      const dialog = screen.getByRole('dialog', { name: 'Activer la lecture automatique ?' });
      expect(within(dialog).getByText(/certificat de retenue à la source/)).toBeInTheDocument();
      expect(within(dialog).getByText(/relevés bancaires ne sont jamais lus/)).toBeInTheDocument();
      unmount();
    }
  });

  it('W-715 the owner turns it on', async () => {
    const { handler, calls } = server(me, off);
    renderApp('/gerant/documents', handler);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Activer…' }));
    await user.click(screen.getByRole('button', { name: 'Activer la lecture automatique' }));
    await waitFor(() => expect(calls[0]?.body).toEqual({ enabled: true }));
    expect(
      await screen.findByText(/Lecture automatique activée par Seif Allah le 13 décembre 2026/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Désactiver' })).toBeInTheDocument();
  });

  it('W-716 the accountant sees the state, without the button', async () => {
    renderApp('/gerant/documents', server(accountant, off).handler);
    expect(await screen.findByText(/Seul le gérant peut l’activer/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Activer…' })).toBeNull();
  });

  it('W-717 nothing is shown when the server cannot read documents', async () => {
    renderApp('/gerant/documents', server(me, { ...off, available: false }).handler);
    await screen.findByRole('heading', { name: 'Documents' });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/Lecture automatique/)).toBeNull();
  });
});
