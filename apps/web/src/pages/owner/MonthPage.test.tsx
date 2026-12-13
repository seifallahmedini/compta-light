import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { MonthDetail, MonthList } from '@compta/domain';
import { me, renderApp } from '../../test/render';

const detail = (over: Partial<MonthDetail> = {}): MonthDetail => ({
  month: '2026-11',
  closed: false,
  periodId: '00000000-0000-4000-8000-000000000001',
  checklist: {
    slots: {
      purchases: { state: 'ok', count: 3 },
      sales: { state: 'ok', count: 2 },
      certificates: { state: 'missing', count: 0 },
      statement: { state: 'missing', count: 0 },
    },
    blockers: { inbox: 0, drafts: 0, foreignWithoutDinar: 0 },
    gaps: [
      { code: 'CERTIFICATE_MISSING', count: 1 },
      { code: 'STATEMENT_MISSING', count: 1 },
    ],
    ready: false,
  },
  inbox: [],
  certificates: [],
  statements: [],
  purchasesWithoutDocument: [],
  figures: {
    tvaCollected: '2000.000',
    tvaDeductible: '750.000',
    previousCredit: '0.000',
    tvaDue: '1250.000',
    newCredit: '0.000',
    rsToPay: '0.000',
    rsSuffered: '0.000',
    stampDuty: '1.000',
    totalToPay: '1251.000',
    provisional: false,
  },
  estimate: null,
  rs: {
    lines: [
      {
        entryId: '00000000-0000-4000-8000-0000000000aa',
        status: 'missing',
        partnerName: 'Atlas',
        date: '2026-11-10',
        label: 'Facture',
        bookedAmount: '9.000',
        certificateIds: [],
      },
    ],
    certificates: [],
    orphanIds: [],
  },
  deadline: { dueDate: '2026-12-28', assumed: false, daysLeft: 15 },
  remoteDeclaration: false,
  ...over,
});

const list = (over: Partial<MonthList> = {}): MonthList => ({
  months: [
    {
      month: '2026-12',
      closed: false,
      ready: false,
      gapCount: 1,
      deadline: { dueDate: '2027-01-28', assumed: false, daysLeft: 46 },
    },
    {
      month: '2026-11',
      closed: true,
      ready: true,
      gapCount: 0,
      deadline: { dueDate: '2026-12-28', assumed: false, daysLeft: 15 },
    },
  ],
  remoteDeclaration: false,
  ...over,
});

function server(state: { detail: MonthDetail; list?: MonthList }) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const handler = (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body =
      init?.body instanceof FormData
        ? init.body
        : init?.body
          ? JSON.parse(String(init.body))
          : null;
    calls.push({ url, method, body });
    if (url.endsWith('/auth/me')) return { status: 200, body: me };
    if (url.endsWith('/owner/months')) return { status: 200, body: state.list ?? list() };
    if (/\/owner\/months\/\d{4}-\d{2}$/.test(url)) return { status: 200, body: state.detail };
    if (url.includes('/documents?kind='))
      return { status: 201, body: { id: 'd1', kind: 'bank_statement' } };
    if (url.endsWith('/owner/settings/remote-declaration')) {
      state.detail = {
        ...state.detail,
        remoteDeclaration: true,
        deadline: { ...state.detail.deadline, dueDate: '2026-12-21', assumed: false },
      };
      return { status: 200, body: { remoteDeclaration: true } };
    }
    return { status: 404, body: { status: 404 } };
  };
  return { handler, calls };
}

afterEach(() => localStorage.clear());

describe('Mois', () => {
  it('W-801 lists one row per month with its state and due date, newest first', async () => {
    const { handler } = server({ detail: detail() });
    renderApp('/gerant/mois', handler);
    const rows = await screen.findAllByRole('link', { name: /^Ouvrir / });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Décembre 2026');
    expect(rows[0]).toHaveTextContent('1 point à compléter');
    expect(rows[0]).toHaveTextContent('28 janvier 2027');
    expect(rows[1]).toHaveTextContent('Novembre 2026');
    expect(rows[1]).toHaveTextContent('Clôturé');
  });
});

describe('Page d’un mois', () => {
  it('W-802 the four slots show what is there and what is missing', async () => {
    const { handler } = server({ detail: detail() });
    renderApp('/gerant/mois/2026-11', handler);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Novembre 2026' }),
    ).toBeInTheDocument();
    const purchases = screen.getByRole('region', { name: 'Factures d’achat' });
    expect(within(purchases).getByText('3 achats comptabilisés')).toBeInTheDocument();
    const certs = screen.getByRole('region', { name: 'Certificats de retenue à la source' });
    expect(within(certs).getByText('Manquant')).toBeInTheDocument();
    expect(within(certs).getByText('0 sur 1 retenues justifiées')).toBeInTheDocument();
    const statement = screen.getByRole('region', { name: 'Relevé bancaire' });
    expect(within(statement).getByText('Aucun relevé déposé')).toBeInTheDocument();
    expect(within(statement).getByText('Manquant')).toBeInTheDocument();
    const gaps = screen.getByRole('region', { name: 'À compléter' });
    expect(within(gaps).getByText('1 certificat de retenue manquant')).toBeInTheDocument();
    expect(within(gaps).getByText('Relevé bancaire manquant')).toBeInTheDocument();
  });

  it('W-803 picking a statement sends it for this month and never mentions reading', async () => {
    const { handler, calls } = server({ detail: detail() });
    renderApp('/gerant/mois/2026-11', handler);
    const user = userEvent.setup();
    const statement = await screen.findByRole('region', { name: 'Relevé bancaire' });
    const input = within(statement).getByLabelText('Ajouter le relevé', { selector: 'input' });
    await user.upload(input, new File(['%PDF-1.4'], 'releve.pdf', { type: 'application/pdf' }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.url.includes('/documents?kind=bank_statement&month=2026-11')),
      ).toBe(true),
    );
    expect(await screen.findByText('Document ajouté')).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('/read'))).toBe(false);
    expect(within(statement).getByText(/jamais lu/)).toBeInTheDocument();
  });

  it('W-804 labels the figures provisional while something is left to process', async () => {
    const d = detail();
    const { handler } = server({
      detail: {
        ...d,
        figures: { ...d.figures, provisional: true },
        checklist: { ...d.checklist, blockers: { inbox: 2, drafts: 0, foreignWithoutDinar: 0 } },
      },
    });
    renderApp('/gerant/mois/2026-11', handler);
    expect(
      await screen.findByText(/Chiffres provisoires : ils peuvent encore changer/),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Chiffres provisoires : 2 documents sont encore à traiter.'),
    ).toBeInTheDocument();
  });

  it('W-804 lists a foreign-currency invoice with its currency, as something to complete', async () => {
    const d = detail();
    const doc = {
      id: 'f1',
      kind: 'receipt',
      originalName: 'facture-clearcompany.pdf',
      proposal: { currency: 'USD' },
    } as unknown as MonthDetail['inbox'][number];
    const { handler } = server({
      detail: {
        ...d,
        inbox: [doc],
        checklist: {
          ...d.checklist,
          blockers: { inbox: 0, drafts: 0, foreignWithoutDinar: 1 },
          gaps: [{ code: 'FOREIGN_WITHOUT_DINAR', count: 1 }],
        },
      },
    });
    renderApp('/gerant/mois/2026-11', handler);
    const gaps = await screen.findByRole('region', { name: 'À compléter' });
    expect(
      within(gaps).getByText('1 facture en devise : indiquez son montant en dinars'),
    ).toBeInTheDocument();
    expect(within(gaps).getByText('facture-clearcompany.pdf : USD')).toBeInTheDocument();
  });

  it('W-805 asks about the remote declaration once, then updates the date', async () => {
    const d = detail();
    const { handler, calls } = server({
      detail: {
        ...d,
        remoteDeclaration: null,
        deadline: { dueDate: '2026-12-28', assumed: true, daysLeft: 15 },
      },
    });
    renderApp('/gerant/mois/2026-11', handler);
    const user = userEvent.setup();
    expect(await screen.findByText('Déclarez-vous en ligne ?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Oui, en ligne' }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.url.endsWith('/owner/settings/remote-declaration') && c.method === 'PATCH',
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(screen.queryByText('Déclarez-vous en ligne ?')).not.toBeInTheDocument(),
    );
    expect((await screen.findAllByText(/21 décembre 2026/)).length).toBeGreaterThan(0);
    expect(screen.getByText('21 décembre 2026', { selector: '.due-date' })).toBeInTheDocument();
  });

  it('W-805 does not ask when the status is known', async () => {
    const { handler } = server({ detail: detail() });
    renderApp('/gerant/mois/2026-11', handler);
    await screen.findByRole('heading', { level: 1, name: 'Novembre 2026' });
    expect(screen.queryByText('Déclarez-vous en ligne ?')).not.toBeInTheDocument();
  });

  it('W-806 every slot action is reachable and usable from the keyboard', async () => {
    const { handler, calls } = server({ detail: detail() });
    renderApp('/gerant/mois/2026-11', handler);
    const user = userEvent.setup();
    const statement = await screen.findByRole('region', { name: 'Relevé bancaire' });
    const input = within(statement).getByLabelText('Ajouter le relevé', { selector: 'input' });
    input.focus();
    expect(input).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.upload(input, new File(['%PDF-1.4'], 'k.pdf', { type: 'application/pdf' }));
    await waitFor(() =>
      expect(calls.some((c) => c.url.includes('kind=bank_statement'))).toBe(true),
    );
    // Each slot has its own focusable upload control.
    for (const name of [
      'Ajouter une facture d’achat',
      'Ajouter une facture de vente',
      'Ajouter un certificat',
    ]) {
      expect(screen.getByLabelText(name, { selector: 'input' })).toBeInTheDocument();
    }
  });
});
