import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { CertificateProposal, DocumentView, MonthDetail } from '@compta/domain';
import { me, renderApp } from '../../test/render';

const SALE_A = '00000000-0000-4000-8000-0000000000a1';
const SALE_B = '00000000-0000-4000-8000-0000000000a2';
const DOC = '00000000-0000-4000-8000-0000000000d1';

const certDoc = { id: DOC, kind: 'rs_certificate', originalName: 'certificat.pdf' } as DocumentView;

const detail = (over: Partial<MonthDetail> = {}): MonthDetail => ({
  month: '2026-11',
  closed: false,
  periodId: '00000000-0000-4000-8000-000000000001',
  checklist: {
    slots: {
      purchases: { state: 'ok', count: 1 },
      sales: { state: 'ok', count: 1 },
      certificates: { state: 'todo', count: 0 },
      statement: { state: 'ok', count: 1 },
    },
    blockers: { inbox: 0, drafts: 0, foreignWithoutDinar: 0 },
    gaps: [],
    ready: true,
  },
  inbox: [],
  certificates: [certDoc],
  statements: [],
  purchasesWithoutDocument: [],
  figures: {
    tvaCollected: '0.000',
    tvaDeductible: '0.000',
    previousCredit: '0.000',
    tvaDue: '0.000',
    newCredit: '0.000',
    rsToPay: '0.000',
    rsSuffered: '0.000',
    stampDuty: '0.000',
    totalToPay: '0.000',
    provisional: false,
  },
  estimate: null,
  rs: { lines: [], certificates: [], orphanIds: [] },
  deadline: { dueDate: '2026-12-28', assumed: false, daysLeft: 15 },
  remoteDeclaration: false,
  ...over,
});

const read = (value: string, confidence: 'high' | 'low' = 'high') => ({
  value,
  text: value,
  confidence,
});
const reading = (confidence: 'high' | 'low' = 'high') => ({
  payerName: read('Société Lac Informatique', confidence),
  payerMf: read('7654321C/A/M/000', confidence),
  date: read('2026-11-20', confidence),
  reference: read('RS-2026-0187', confidence),
  base: read('1000.000', confidence),
  rateBp: read('150', confidence),
  amount: read('15.000', confidence),
});
const sale = (id: string, amount: string, label = 'Facture V-1') => ({
  entryId: id,
  partnerId: null,
  partnerName: 'Société Lac Informatique',
  date: '2026-11-10',
  label,
  amount,
});
const proposal = (over: Partial<CertificateProposal> = {}): CertificateProposal => ({
  reading: reading(),
  month: '2026-11',
  payer: null,
  candidates: [sale(SALE_A, '15.000')],
  suggestedEntryId: SALE_A,
  ...over,
});

function server(state: {
  detail: MonthDetail;
  proposal: CertificateProposal;
  closeStatus?: number;
}) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const handler = (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/auth/me')) return { status: 200, body: me };
    if (url.endsWith('/owner/ai-settings')) {
      return {
        status: 200,
        body: { available: true, enabled: false, enabledAt: null, enabledBy: null },
      };
    }
    if (/\/owner\/months\/\d{4}-\d{2}$/.test(url)) return { status: 200, body: state.detail };
    if (url.endsWith(`/documents/${DOC}/certificate-proposal`))
      return { status: 200, body: state.proposal };
    if (url.endsWith(`/documents/${DOC}/confirm-certificate`)) return { status: 201, body: {} };
    if (url.endsWith('/close')) return { status: state.closeStatus ?? 200, body: {} };
    return { status: 404, body: { status: 404 } };
  };
  return { handler, calls };
}

afterEach(() => localStorage.clear());

const openSheet = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole('button', { name: 'Vérifier et enregistrer' }));
  return screen.findByRole('dialog');
};

describe('Certificat de retenue', () => {
  it('W-807 a clear reading shows payer, amounts and the proposed sale, and saves in one tap', async () => {
    const { handler, calls } = server({ detail: detail(), proposal: proposal() });
    renderApp('/gerant/mois/2026-11', handler);
    const user = userEvent.setup();
    const dialog = await openSheet(user);
    expect(await within(dialog).findByText('Société Lac Informatique')).toBeInTheDocument();
    expect(within(dialog).getAllByText(/15,000 DT/).length).toBeGreaterThan(0);
    expect(within(dialog).getByText(/Facture V-1/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() =>
      expect(calls.some((c) => c.url.endsWith('/confirm-certificate'))).toBe(true),
    );
    const sent = calls.find((c) => c.url.endsWith('/confirm-certificate'))!.body;
    expect(sent).toMatchObject({
      payerName: 'Société Lac Informatique',
      month: '2026-11',
      base: '1000.000',
      rateBp: 150,
      amount: '15.000',
      entryId: SALE_A,
    });
  });

  it('W-808 an unsure reading opens the fields, marked to check', async () => {
    const { handler } = server({
      detail: detail(),
      proposal: proposal({ reading: reading('low'), suggestedEntryId: null }),
    });
    renderApp('/gerant/mois/2026-11', handler);
    const user = userEvent.setup();
    const dialog = await openSheet(user);
    const payer = await within(dialog).findByLabelText('Client qui a retenu');
    expect(payer).toHaveValue('Société Lac Informatique');
    expect(within(dialog).getAllByText('à vérifier').length).toBeGreaterThan(0);
  });

  it('W-808 without a reading the fields are empty and say so', async () => {
    const { handler } = server({
      detail: detail(),
      proposal: proposal({ reading: {}, suggestedEntryId: null, candidates: [] }),
    });
    renderApp('/gerant/mois/2026-11', handler);
    const user = userEvent.setup();
    const dialog = await openSheet(user);
    expect(await within(dialog).findByText(/n’a pas été lu/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Client qui a retenu')).toHaveValue('');
  });

  it('W-809 shows both amounts when they differ and corrects nothing', async () => {
    const { handler, calls } = server({
      detail: detail(),
      proposal: proposal({ candidates: [sale(SALE_A, '12.000')], suggestedEntryId: null }),
    });
    renderApp('/gerant/mois/2026-11', handler);
    const user = userEvent.setup();
    const dialog = await openSheet(user);
    await user.click(await within(dialog).findByRole('radio', { name: /Facture V-1/ }));
    expect(within(dialog).getByText('Les montants ne correspondent pas')).toBeInTheDocument();
    expect(
      within(dialog).getByText(/12,000 DT/, { selector: '.cert-mismatch *' }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/15,000 DT/, { selector: '.cert-mismatch *' }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/Rien n’est corrigé/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/confirm-certificate'))).toBe(false);
  });

  it('W-810 several equal sales are listed and none is chosen for the owner', async () => {
    const { handler } = server({
      detail: detail(),
      proposal: proposal({
        candidates: [sale(SALE_A, '15.000', 'Facture V-1'), sale(SALE_B, '15.000', 'Facture V-2')],
        suggestedEntryId: null,
      }),
    });
    renderApp('/gerant/mois/2026-11', handler);
    const user = userEvent.setup();
    const dialog = await openSheet(user);
    const radios = await within(dialog).findAllByRole('radio');
    expect(radios).toHaveLength(3); // two sales and "Aucune de ces ventes"
    for (const r of radios) expect(r).not.toBeChecked();
  });
});

describe('Clôturer le mois', () => {
  it('W-811 a complete month closes after stating the effect, without the "anyway" button', async () => {
    const { handler, calls } = server({
      detail: detail({ certificates: [] }),
      proposal: proposal(),
    });
    renderApp('/gerant/mois/2026-11', handler);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Clôturer le mois' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/verrouille le mois/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Clôturer malgré tout' })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Clôturer le mois' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/close'))).toBe(true));
    expect(calls.find((c) => c.url.endsWith('/close'))!.body).toEqual({ acceptGaps: false });
  });

  it('W-811 gaps are listed and only then "Clôturer malgré tout" is offered', async () => {
    const d = detail({ certificates: [] });
    const { handler, calls } = server({
      detail: {
        ...d,
        checklist: {
          ...d.checklist,
          ready: false,
          gaps: [
            { code: 'CERTIFICATE_MISSING', count: 1 },
            { code: 'STATEMENT_MISSING', count: 1 },
          ],
        },
      },
      proposal: proposal(),
    });
    renderApp('/gerant/mois/2026-11', handler);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Clôturer le mois' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('1 certificat de retenue manquant')).toBeInTheDocument();
    expect(within(dialog).getByText('Relevé bancaire manquant')).toBeInTheDocument();
    expect(within(dialog).getByText(/notés dans l’historique/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Clôturer malgré tout' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/close'))).toBe(true));
    expect(calls.find((c) => c.url.endsWith('/close'))!.body).toEqual({ acceptGaps: true });
  });

  it('W-811 documents still to process block the closing', async () => {
    const d = detail({ certificates: [] });
    const { handler } = server({
      detail: {
        ...d,
        checklist: {
          ...d.checklist,
          ready: false,
          blockers: { inbox: 2, drafts: 0, foreignWithoutDinar: 0 },
          gaps: [{ code: 'INBOX', count: 2 }],
        },
      },
      proposal: proposal(),
    });
    renderApp('/gerant/mois/2026-11', handler);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Clôturer le mois' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('À régler avant de clôturer')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Clôturer malgré tout' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Clôturer le mois' })).toBeNull();
  });

  it('a closed month has no close button', async () => {
    const { handler } = server({
      detail: detail({ closed: true, certificates: [] }),
      proposal: proposal(),
    });
    renderApp('/gerant/mois/2026-11', handler);
    await screen.findByRole('heading', { level: 1, name: 'Novembre 2026' });
    expect(screen.queryByRole('button', { name: 'Clôturer le mois' })).toBeNull();
  });
});
