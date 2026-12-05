import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AuditEvent } from '@compta/domain';
import { me, renderApp } from '../../test/render';

const actor = { id: 'u1', name: 'Seif Allah', email: 'seif@titancore.tn' };
const ev = (over: Partial<AuditEvent>): AuditEvent => ({
  id: crypto.randomUUID(),
  at: '2027-03-10T09:15:00Z',
  action: 'entry.post',
  actor,
  targetType: 'entry',
  targetId: 'e1',
  details: {},
  ...over,
});

const page1 = [
  ev({
    action: 'period.unlock',
    at: '2027-04-02T08:00:00Z',
    targetType: 'period',
    targetId: 'p3',
    details: { month: '2027-03', reason: 'Facture oubliée', declared: null },
  }),
  ev({
    action: 'entry.reverse',
    targetId: 'e2',
    details: {
      number: 'VT-2027-0004',
      reversedId: 'e1',
      reversedNumber: 'VT-2027-0003',
      label: 'Extourne',
    },
  }),
  ev({
    details: { number: 'VT-2027-0003', label: 'Facture F-003', source: 'quick-sale' },
  }),
];
const page2 = [
  ev({
    action: 'member.join',
    at: '2027-01-05T10:00:00Z',
    actor: { id: 'u2', name: 'Leïla Ben Amor', email: 'leila@cabinet.tn' },
    targetType: 'member',
    details: { role: 'accountant' },
  }),
];

describe('history page', () => {
  it('lists events as sentences by day, filters by family and loads older ones', async () => {
    const { fetchMock } = renderApp('/historique', (url) => {
      if (url.endsWith('/auth/me')) return { status: 200, body: me };
      if (url.includes('/audit-events')) {
        const u = new URL(url, 'http://x');
        if (u.searchParams.get('before'))
          return { status: 200, body: { events: page2, nextCursor: null } };
        return { status: 200, body: { events: page1, nextCursor: page1[2]!.id } };
      }
      return { status: 404, body: { status: 404 } };
    });

    const posted = await screen.findByText(/a comptabilisé/);
    const line = posted.closest('li')!;
    expect(within(line).getByRole('link', { name: 'VT-2027-0003' })).toHaveAttribute(
      'href',
      '/ecritures/e1',
    );
    expect(within(line).getByText('Facture F-003 · facture de vente saisie')).toBeInTheDocument();

    const reversed = screen.getByText(/a extourné/).closest('li')!;
    expect(within(reversed).getByRole('link', { name: 'VT-2027-0004' })).toHaveAttribute(
      'href',
      '/ecritures/e2',
    );

    const reopened = screen.getByText(/a rouvert/).closest('li')!;
    expect(within(reopened).getByRole('link', { name: 'mars 2027' })).toHaveAttribute(
      'href',
      '/declaration?mois=2027-03',
    );
    expect(within(reopened).getByText('Raison : Facture oubliée')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /2 avril 2027/ })).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Afficher les événements plus anciens' }),
    );
    expect(await screen.findByText('Leïla Ben Amor')).toBeInTheDocument();
    expect(screen.getByText('Début de l’historique.')).toBeInTheDocument();
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain(`before=${page1[2]!.id}`);

    await userEvent.click(screen.getByRole('button', { name: 'Clôtures' }));
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('family=period'))).toBe(true);
  });

  it('explains an empty history', async () => {
    renderApp('/historique', (url) => {
      if (url.endsWith('/auth/me')) return { status: 200, body: me };
      if (url.includes('/audit-events'))
        return { status: 200, body: { events: [], nextCursor: null } };
      return { status: 404, body: { status: 404 } };
    });
    expect(await screen.findByText(/Rien pour le moment/)).toBeInTheDocument();
  });
});
