import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { me, renderApp } from '../../test/render';

const existing = {
  id: 'p1',
  kind: 'supplier',
  name: 'Papeterie du Lac',
  matriculeFiscal: '1234567RAM000',
  address: 'Tunis',
  rsCode: 'RS_ACH_1',
  isArchived: false,
};

function api(list: unknown[] = []) {
  const posted: unknown[] = [];
  const handler = (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
    if (path === '/auth/me') return { status: 200, body: me };
    if (path === '/company')
      return { status: 200, body: { id: 't1', name: 'TitanCore SUARL', matriculeFiscal: 'X' } };
    if (path === '/partners' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      posted.push(body);
      return { status: 201, body: { id: 'new', isArchived: false, ...body } };
    }
    if (path === '/partners') return { status: 200, body: list };
    return { status: 404, body: { status: 404 } };
  };
  return { handler, posted };
}

describe('partners', () => {
  it('lists partners with the MF in its printed form and the RS rate', async () => {
    renderApp('/tiers', api([existing]).handler);
    expect(await screen.findByText('1234567R/A/M/000')).toBeInTheDocument();
    expect(screen.getByText('1 %')).toBeInTheDocument();
    expect(screen.getByText('Fournisseur')).toBeInTheDocument();
  });

  it('normalises the MF as you type and sends the canonical form', async () => {
    const { handler, posted } = api();
    renderApp('/tiers', handler);
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'Nouveau tiers' }))[0]!);
    await user.click(screen.getByRole('radio', { name: 'Fournisseur' }));
    await user.type(screen.getByLabelText('Nom ou raison sociale'), 'Atelier Ben Salah');
    await user.type(screen.getByLabelText(/Matricule fiscal/), '7654321c a m 000');
    expect(screen.getByText('Sera enregistré sous 7654321C/A/M/000')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Retenue à la source habituelle'), 'RS_HON_3');
    await user.click(screen.getByRole('button', { name: 'Ajouter le tiers' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({
      kind: 'supplier',
      name: 'Atelier Ben Salah',
      matriculeFiscal: '7654321C/A/M/000',
      rsCode: 'RS_HON_3',
    });
    expect(await screen.findByText('Atelier Ben Salah ajouté.')).toBeInTheDocument();
  });

  it('blocks an invalid MF with a readable message', async () => {
    const { handler, posted } = api();
    renderApp('/tiers?nouveau=1', handler);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Nom ou raison sociale'), 'Client X');
    await user.type(screen.getByLabelText(/Matricule fiscal/), '12345');
    await user.click(screen.getByRole('button', { name: 'Ajouter le tiers' }));
    expect(screen.getByText(/Matricule fiscal invalide/)).toBeInTheDocument();
    expect(posted).toHaveLength(0);
    // A customer has no withholding choice.
    expect(screen.queryByLabelText('Retenue à la source habituelle')).toBeNull();
  });
});
