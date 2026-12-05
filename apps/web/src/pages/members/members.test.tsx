import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { me, renderApp } from '../../test/render';

const members = {
  members: [
    {
      userId: 'u1',
      email: 'seif@titancore.tn',
      fullName: 'Seif Allah',
      role: 'owner',
      joinedAt: '2027-01-02T09:00:00Z',
    },
    {
      userId: 'u2',
      email: 'leila@cabinet.tn',
      fullName: 'Leïla Ben Amor',
      role: 'accountant',
      joinedAt: '2027-02-10T09:00:00Z',
    },
  ],
  invitations: [
    {
      id: 'i1',
      email: 'stagiaire@cabinet.tn',
      role: 'accountant',
      createdAt: '2027-03-01T09:00:00Z',
      expiresAt: '2027-03-08T09:00:00Z',
    },
  ],
};

describe('members page', () => {
  it('the owner creates an invitation link and copies it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { fetchMock } = renderApp('/membres', (url, init) => {
      if (url.endsWith('/auth/me')) return { status: 200, body: me };
      if (url.endsWith('/members')) return { status: 200, body: members };
      if (url.endsWith('/invitations') && init?.method === 'POST')
        return {
          status: 201,
          body: {
            id: 'i2',
            email: 'nouveau@cabinet.tn',
            role: 'accountant',
            createdAt: '2027-03-02T09:00:00Z',
            expiresAt: '2027-03-09T09:00:00Z',
            link: 'http://localhost:5173/invitation/abcdefghijklmnopqrstuvwxyz0123456789',
          },
        };
      return { status: 404, body: { status: 404 } };
    });

    const table = await screen.findByRole('table');
    expect(within(table).getByText('Leïla Ben Amor')).toBeInTheDocument();
    expect(within(table).getByText('(vous)')).toBeInTheDocument();
    // No "remove" button on your own row.
    expect(screen.queryByRole('button', { name: 'Retirer l’accès de Seif Allah' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Retirer l’accès de Leïla Ben Amor' })).toBeVisible();
    expect(screen.getByText('stagiaire@cabinet.tn')).toBeInTheDocument();

    const invite = screen.getByRole('region', { name: 'Inviter votre expert-comptable' });
    await userEvent.click(within(invite).getByRole('button', { name: 'Créer le lien' }));
    expect(await within(invite).findByText('Adresse e-mail invalide')).toBeInTheDocument();

    await userEvent.type(within(invite).getByLabelText('Adresse e-mail'), 'nouveau@cabinet.tn');
    await userEvent.click(within(invite).getByRole('button', { name: 'Créer le lien' }));
    const ready = await screen.findByRole('region', { name: 'Lien pour nouveau@cabinet.tn' });
    const post = fetchMock.mock.calls.find(
      ([u, i]) => String(u).endsWith('/invitations') && i?.method === 'POST',
    );
    expect(JSON.parse(String(post![1]!.body))).toEqual({
      email: 'nouveau@cabinet.tn',
      role: 'accountant',
    });

    await userEvent.click(within(ready).getByRole('button', { name: 'Copier le lien' }));
    expect(writeText).toHaveBeenCalledWith(
      'http://localhost:5173/invitation/abcdefghijklmnopqrstuvwxyz0123456789',
    );
  });

  it('an accountant sees the members but cannot invite or remove', async () => {
    renderApp('/membres', (url) => {
      if (url.endsWith('/auth/me')) return { status: 200, body: { ...me, role: 'accountant' } };
      if (url.endsWith('/members')) return { status: 200, body: { ...members, invitations: [] } };
      return { status: 404, body: { status: 404 } };
    });
    await screen.findByRole('table');
    expect(screen.getByText('Seul le gérant peut inviter ou retirer des membres.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Retirer/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Inviter votre expert-comptable' })).toBeNull();
  });
});

describe('invitation page', () => {
  const preview = {
    companyName: 'TitanCore SUARL',
    email: 'leila@cabinet.tn',
    role: 'accountant',
    invitedBy: 'Seif Allah',
    existingUser: false,
  };

  it('a new person sets a password and joins', async () => {
    const { fetchMock } = renderApp('/invitation/tok-tok-tok-tok-tok-tok-tok', (url, init) => {
      if (url.endsWith('/auth/me')) return { status: 401, body: { status: 401 } };
      if (url.endsWith('/accept') && init?.method === 'POST')
        return { status: 200, body: { userId: 'u2', tenantId: 't1' } };
      if (url.includes('/invitations/')) return { status: 200, body: preview };
      return { status: 404, body: { status: 404 } };
    });
    expect(
      await screen.findByRole('heading', { name: 'Rejoindre TitanCore SUARL' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Seif Allah vous invite .* expert-comptable/)).toBeInTheDocument();
    expect(screen.getByLabelText('Votre adresse e-mail')).toHaveValue('leila@cabinet.tn');

    await userEvent.type(screen.getByLabelText('Nom complet'), 'Leïla Ben Amor');
    await userEvent.type(screen.getByLabelText('Choisissez un mot de passe'), 'court');
    await userEvent.click(screen.getByRole('button', { name: 'Rejoindre TitanCore SUARL' }));
    expect(await screen.findByText(/au moins 10 caractères/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Choisissez un mot de passe'), '-mais-plus-long');
    await userEvent.click(screen.getByRole('button', { name: 'Rejoindre TitanCore SUARL' }));
    const accept = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/accept'));
    expect(JSON.parse(String(accept![1]!.body))).toEqual({
      password: 'court-mais-plus-long',
      fullName: 'Leïla Ben Amor',
    });
  });

  it('a used link explains what to do', async () => {
    renderApp('/invitation/tok-tok-tok-tok-tok-tok-tok', (url) => {
      if (url.endsWith('/auth/me')) return { status: 401, body: { status: 401 } };
      if (url.includes('/invitations/'))
        return { status: 410, body: { status: 410, code: 'INVITATION_GONE' } };
      return { status: 404, body: { status: 404 } };
    });
    expect(await screen.findByRole('heading', { name: 'Invitation expirée' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Aller à la connexion' })).toHaveAttribute(
      'href',
      '/connexion',
    );
  });
});
