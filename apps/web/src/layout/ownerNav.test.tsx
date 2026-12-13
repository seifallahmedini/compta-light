import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { me, renderApp } from '../test/render';
import { VIEW_KEY } from './viewMode';

const handler = (who: object) => (url: string) => {
  if (url.endsWith('/auth/me')) return { status: 200, body: who };
  return { status: 404, body: { status: 404 } };
};
const accountant = {
  ...me,
  role: 'accountant',
  memberships: [{ tenantId: 't1', tenantName: 'TitanCore SUARL', role: 'accountant' }],
};
const navLinks = async () => {
  const nav = await screen.findByRole('navigation', { name: 'Navigation principale' });
  return within(nav)
    .getAllByRole('link')
    .map((a) => a.textContent);
};

afterEach(() => localStorage.clear());

describe('owner navigation', () => {
  it('W-601 an owner sees the owner space', async () => {
    renderApp('/gerant/documents', handler(me));
    expect(await navLinks()).toEqual(['Accueil', 'Documents', 'Mois', 'Impôts', 'Mon comptable']);
  });

  it('W-602 an accountant sees the full books', async () => {
    renderApp('/ecritures', handler(accountant));
    const links = await navLinks();
    expect(links).toContain('Écritures');
    expect(links).toContain('Balance générale');
    expect(links).not.toContain('Impôts');
  });

  it('W-603 the view can be switched and is remembered', async () => {
    const user = userEvent.setup();
    const first = renderApp('/gerant/documents', handler(me));
    await user.click(await screen.findByRole('button', { name: /Mon compte/ }));
    await user.click(screen.getByRole('button', { name: 'Vue comptable complète' }));
    expect(await navLinks()).toContain('Écritures');
    expect(localStorage.getItem(VIEW_KEY)).toBe('accountant');
    first.unmount();
    renderApp('/gerant/documents', handler(me));
    expect(await navLinks()).toContain('Écritures');
  });

  it('W-604 the owner pages are in the command bar', async () => {
    const user = userEvent.setup();
    renderApp('/gerant/documents', handler(accountant));
    await user.click(await screen.findByRole('button', { name: /Rechercher/ }));
    await user.keyboard('impots');
    expect(await screen.findByRole('option', { name: /Impôts/ })).toBeInTheDocument();
  });
});
