import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { me, renderApp } from '../../test/render';

const years = [
  { id: 'fy', year: 2027, startDate: '2027-01-01', endDate: '2027-12-31', periods: [] },
];

function server(opts: { accountants: boolean; packStatus?: number }) {
  return (url: string) => {
    if (url.endsWith('/auth/me')) return { status: 200, body: me };
    if (url.endsWith('/members')) {
      return {
        status: 200,
        body: {
          members: [
            {
              userId: 'u1',
              email: me.user.email,
              fullName: 'Seif Allah',
              role: 'owner',
              joinedAt: '2027-01-02T00:00:00Z',
            },
            ...(opts.accountants
              ? [
                  {
                    userId: 'u2',
                    email: 'leila@cabinet.tn',
                    fullName: 'Leïla Ben Amor',
                    role: 'accountant',
                    joinedAt: '2027-02-01T00:00:00Z',
                  },
                ]
              : []),
          ],
          invitations: [],
        },
      };
    }
    if (url.endsWith('/fiscal-years')) return { status: 200, body: years };
    if (url.endsWith('/documents/missing')) {
      return {
        status: 200,
        body: [
          {
            kind: 'entry',
            id: 'e1',
            date: '2027-03-01',
            label: 'X',
            amount: '10.000',
            entryNumber: null,
          },
        ],
      };
    }
    if (url.includes('/owner/pack?year=2027')) {
      return opts.packStatus
        ? {
            status: opts.packStatus,
            body: { status: opts.packStatus, title: 'Le dossier de l’année est trop volumineux' },
          }
        : { status: 200, body: {} };
    }
    return { status: 404, body: { status: 404 } };
  };
}

afterEach(() => localStorage.clear());

describe('Mon comptable', () => {
  it('W-630 shows the accountant and the year pack with what is missing', async () => {
    renderApp('/gerant/comptable', server({ accountants: true }));
    expect(await screen.findByText('Leïla Ben Amor')).toBeInTheDocument();
    expect(await screen.findByText(/1 justificatif manque encore/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Télécharger le dossier 2027' })).toBeEnabled();
  });

  it('W-631 without an accountant, offers the invitation', async () => {
    renderApp('/gerant/comptable', server({ accountants: false }));
    expect(await screen.findByText(/Aucun comptable n’a encore accès/)).toBeInTheDocument();
    expect(screen.getByLabelText(/e-mail/i)).toBeInTheDocument();
  });

  it('W-632 downloads the pack, and says why when it is refused', async () => {
    const createUrl = vi.fn(() => 'blob:pack');
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() }),
    );
    const user = userEvent.setup();
    const first = renderApp('/gerant/comptable', server({ accountants: true }));
    await user.click(await screen.findByRole('button', { name: 'Télécharger le dossier 2027' }));
    expect(await screen.findByText('Dossier téléchargé')).toBeInTheDocument();
    expect(createUrl).toHaveBeenCalled();
    first.unmount();
    renderApp('/gerant/comptable', server({ accountants: true, packStatus: 413 }));
    await user.click(await screen.findByRole('button', { name: 'Télécharger le dossier 2027' }));
    await waitFor(() =>
      expect(screen.getByText('Le dossier de l’année est trop volumineux')).toBeInTheDocument(),
    );
  });
});
