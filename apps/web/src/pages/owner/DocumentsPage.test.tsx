import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { DocumentView, MissingDocument } from '@compta/domain';
import { me, renderApp } from '../../test/render';

const doc = (over: Partial<DocumentView> = {}): DocumentView => ({
  id: 'd1',
  kind: 'receipt',
  status: 'inbox',
  originalName: 'steg-mars.pdf',
  mime: 'application/pdf',
  size: 1000,
  suggestions: {},
  importId: null,
  entryId: null,
  bankLineId: null,
  entry: null,
  createdAt: '2027-03-05T10:00:00.000Z',
  ...over,
});

const accounts = [
  { id: 'a606', code: '606', label: 'Achats non stockés', isPostable: true, archivedAt: null },
  { id: 'a604', code: '604', label: 'Achats d’études', isPostable: true, archivedAt: null },
  { id: 'a706', code: '706', label: 'Prestations de services', isPostable: true, archivedAt: null },
];
const system = [
  { role: 'DEFAULT_EXPENSE', accountId: 'a604' },
  { role: 'DEFAULT_REVENUE', accountId: 'a706' },
];
const missingItem: MissingDocument = {
  kind: 'entry',
  id: 'e9',
  date: '2027-02-10',
  label: 'Papeterie du Lac',
  amount: '120.000',
  entryNumber: 'AC-2027-0003',
};

interface State {
  inbox: DocumentView[];
  linked: DocumentView[];
  missing: MissingDocument[];
  calls: { url: string; method: string; body: unknown }[];
  uploadStatus?: number;
  aiEnabled?: boolean;
  readFails?: boolean;
  afterRead?: Partial<DocumentView>;
  /** The reading answers only once this resolves (the panel shows the unread document first). */
  readGate?: Promise<void>;
}

function server(state: State) {
  return (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body =
      typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : (init?.body ?? null);
    if (method !== 'GET') state.calls.push({ url, method, body });
    if (url.endsWith('/auth/me')) return { status: 200, body: me };
    if (url.endsWith('/accounts')) return { status: 200, body: accounts };
    if (url.endsWith('/settings/system-accounts')) return { status: 200, body: system };
    if (url.endsWith('/documents?status=inbox')) return { status: 200, body: state.inbox };
    if (url.endsWith('/documents?status=linked')) return { status: 200, body: state.linked };
    if (url.endsWith('/documents/missing')) return { status: 200, body: state.missing };
    if (url.endsWith('/owner/ai-settings')) {
      const enabled = Boolean(state.aiEnabled);
      return {
        status: 200,
        body: { available: enabled, enabled, enabledAt: null, enabledBy: null },
      };
    }
    const read = /\/documents\/([\w-]+)\/read$/.exec(url);
    if (read) {
      const answer = () => {
        if (state.readFails)
          return { status: 200, body: { document: state.inbox[0], reading: { outcome: 'error' } } };
        state.inbox = state.inbox.map((d) => (d.id === read[1] ? { ...d, ...state.afterRead } : d));
        return { status: 200, body: { document: state.inbox[0], reading: { outcome: 'ok' } } };
      };
      if (state.readGate) return state.readGate.then(answer);
      if (state.readFails)
        return { status: 200, body: { document: state.inbox[0], reading: { outcome: 'error' } } };
      state.inbox = state.inbox.map((d) => (d.id === read[1] ? { ...d, ...state.afterRead } : d));
      return { status: 200, body: { document: state.inbox[0], reading: { outcome: 'ok' } } };
    }
    if (url.endsWith('/documents') && method === 'POST') {
      if (state.uploadStatus) {
        return {
          status: state.uploadStatus,
          body: { status: state.uploadStatus, title: 'Ce fichier est déjà dans vos documents' },
        };
      }
      const created = doc({ id: 'new', originalName: 'photo.jpg', mime: 'image/jpeg' });
      state.inbox = [created, ...state.inbox];
      return { status: 201, body: created };
    }
    const action = /\/documents\/([\w-]+)\/(confirm|link|discard|restore)$/.exec(url);
    if (action) {
      const [, id, verb] = action;
      const target = [...state.inbox, ...state.linked].find((d) => d.id === id) ?? doc({ id });
      if (verb === 'restore') state.inbox = [target, ...state.inbox];
      else state.inbox = state.inbox.filter((d) => d.id !== id);
      return { status: 200, body: { ...target, status: verb === 'restore' ? 'inbox' : 'linked' } };
    }
    if (/\/documents\/[\w-]+\/teif$/.test(url)) {
      return {
        status: 200,
        body: {
          importId: 'i1',
          direction: 'purchase',
          fileName: 'fa.xml',
          review: ['SUPPLIER_NEW'],
          supplier: {
            id: null,
            name: 'Garage',
            matriculeFiscal: '1234567RAM000',
            hasDefaultAccount: false,
          },
          input: {},
          invoice: {
            version: '1.8.8',
            documentType: 'I-11',
            number: 'FA-2026-0417',
            date: '2027-01-15',
            supplier: {
              identifier: '1234567RAM000',
              identifierType: 'I-01',
              name: 'GARAGE AUTO LAC SARL',
            },
            buyer: { identifier: '7654321CAM000', identifierType: 'I-01', name: 'TITANCORE SUARL' },
            lines: [{ label: 'Réparation', ht: '100.000', taxCode: 'TVA19', rateBp: 1900 }],
            taxes: [{ code: 'TVA19', rateBp: 1900, base: '100.000', amount: '19.000' }],
            otherTaxes: [],
            stamp: '1.000',
            totalHt: '100.000',
            totalTtc: '120.000',
            ttnRef: null,
            referenceDate: null,
            cev: null,
            signed: false,
            signingTime: null,
          },
        },
      };
    }
    return { status: 404, body: { status: 404 } };
  };
}

const fresh = (over: Partial<State> = {}): State => ({
  inbox: [],
  linked: [],
  missing: [],
  calls: [],
  ...over,
});
const file = (name: string, type: string) => new File(['x'], name, { type });

afterEach(() => localStorage.clear());

describe('Documents page', () => {
  it('W-610 a file added with the button lands in the inbox', async () => {
    const state = fresh();
    renderApp('/gerant/documents', server(state));
    const user = userEvent.setup();
    await user.upload(
      await screen.findByLabelText('Ajouter un document'),
      file('photo.jpg', 'image/jpeg'),
    );
    expect(await screen.findByRole('button', { name: /photo\.jpg/ })).toBeInTheDocument();
    expect(state.calls.some((c) => c.url.endsWith('/documents') && c.method === 'POST')).toBe(true);
    expect(await screen.findByText('Document ajouté')).toBeInTheDocument();
  });

  it('W-611 a refused file says why', async () => {
    renderApp('/gerant/documents', server(fresh({ uploadStatus: 409 })));
    const user = userEvent.setup();
    await user.upload(
      await screen.findByLabelText('Ajouter un document'),
      file('a.pdf', 'application/pdf'),
    );
    expect(
      await screen.findByText('a.pdf : Ce fichier est déjà dans vos documents'),
    ).toBeInTheDocument();
  });

  it('W-612 the form starts from what was read on the PDF and books the expense', async () => {
    const state = fresh({
      inbox: [
        doc({
          suggestions: {
            date: { value: '2027-03-02', text: 'Date : 02/03/2027' },
            totalTtc: { value: '120.000', text: 'Total TTC 120,000' },
            notes: ['TOTALS_WITH_STAMP'],
          },
        }),
      ],
    });
    renderApp('/gerant/documents', server(state));
    const user = userEvent.setup();
    const sheet = await screen.findByRole('region', { name: 'Ce document' });
    expect(within(sheet).getByLabelText('Date de la facture')).toHaveValue('2027-03-02');
    expect(within(sheet).getByLabelText('Timbre fiscal de 1 dinar compris')).toBeChecked();
    expect(within(sheet).getByText(/Soit 100,000 HT et 19,000 de TVA/)).toBeInTheDocument();
    await user.type(within(sheet).getByLabelText('Fournisseur'), 'STEG');
    await user.type(within(sheet).getByLabelText('Numéro de la facture'), 'F-77');
    await user.click(within(sheet).getByRole('button', { name: 'Enregistrer la dépense' }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/d1/confirm'))).toBe(true));
    const sent = state.calls.find((c) => c.url.endsWith('/d1/confirm'))!.body as {
      input: Record<string, unknown>;
      post: boolean;
    };
    expect(sent.post).toBe(true);
    expect(sent.input).toMatchObject({
      kind: 'purchase',
      date: '2027-03-02',
      reference: 'F-77',
      partnerName: 'STEG',
      stamp: '1.000',
      totalTtc: '120.000',
      lines: [{ accountId: 'a604', ht: '100.000', taxCode: 'TVA19' }],
    });
    expect(await screen.findByText('Document enregistré en comptabilité')).toBeInTheDocument();
    expect(await screen.findByText(/Rien à traiter/)).toBeInTheDocument();
  });

  it('W-613 an El Fatoora file shows the invoice and what to check', async () => {
    const state = fresh({
      inbox: [
        doc({
          kind: 'teif_purchase',
          mime: 'application/xml',
          originalName: 'fa.xml',
          importId: 'i1',
        }),
      ],
    });
    renderApp('/gerant/documents', server(state));
    const user = userEvent.setup();
    expect(
      await screen.findByText('Nouveau fournisseur : il sera ajouté à vos tiers.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/FA-2026-0417/).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Enregistrer la facture' }));
    await waitFor(() =>
      expect(state.calls.find((c) => c.url.endsWith('/d1/confirm'))?.body).toEqual({
        kind: 'teif',
        post: true,
      }),
    );
  });

  it('W-614 a document can justify a purchase already booked', async () => {
    const state = fresh({ inbox: [doc()], missing: [missingItem] });
    renderApp('/gerant/documents', server(state));
    const user = userEvent.setup();
    const sheet = await screen.findByRole('region', { name: 'Ce document' });
    // The attach list became searchable (owner-ai-assist step 9): pick the row, then Joindre.
    await user.click(within(sheet).getByRole('option', { name: /Papeterie du Lac/ }));
    await user.click(within(sheet).getByRole('button', { name: 'Joindre' }));
    await waitFor(() =>
      expect(state.calls.find((c) => c.url.endsWith('/d1/link'))?.body).toEqual({ entryId: 'e9' }),
    );
    expect(await screen.findByText('Document joint')).toBeInTheDocument();
  });

  it('W-615 a discarded document can come back with "Annuler"', async () => {
    const state = fresh({ inbox: [doc()] });
    renderApp('/gerant/documents', server(state));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Écarter' }));
    expect(await screen.findByText('Document écarté')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/d1/restore'))).toBe(true));
    expect(await screen.findByRole('button', { name: /steg-mars\.pdf/ })).toBeInTheDocument();
  });

  it('W-616 a missing document is added from its row', async () => {
    const state = fresh({ missing: [missingItem] });
    renderApp('/gerant/documents?vue=manquants', server(state));
    const user = userEvent.setup();
    expect(await screen.findByText('Achat AC-2027-0003')).toBeInTheDocument();
    await user.upload(
      screen.getByLabelText('Ajouter le justificatif : Papeterie du Lac'),
      file('papeterie.pdf', 'application/pdf'),
    );
    await waitFor(() =>
      expect(state.calls.find((c) => c.url.endsWith('/new/link'))?.body).toEqual({ entryId: 'e9' }),
    );
    expect(await screen.findByText('Justificatif ajouté')).toBeInTheDocument();
  });

  it('W-617 empty states say what to do', async () => {
    renderApp('/gerant/documents', server(fresh()));
    expect(await screen.findByText(/Rien à traiter/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: /Justificatifs manquants/ }));
    expect(await screen.findByText(/ont leur justificatif/)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Classés' }));
    expect(await screen.findByText('Aucun document classé pour l’instant.')).toBeInTheDocument();
  });
});

describe('Documents page, second pass', () => {
  const ready = {
    proposal: {
      kind: 'purchase' as const,
      partnerId: null,
      partnerName: { value: 'Café des Arts', confidence: 'high' as const, source: 'ai' as const },
      partnerMf: null,
      date: { value: '2026-12-04', confidence: 'high' as const, source: 'ai' as const },
      reference: { value: '004512', confidence: 'high' as const, source: 'ai' as const },
      totalTtc: { value: '12.500', confidence: 'high' as const, source: 'ai' as const },
      taxCode: { value: 'TVA19', confidence: 'high' as const, source: 'ai' as const },
      stamp: { value: false, confidence: 'medium' as const, source: 'default' as const },
      accountId: { value: 'a604', confidence: 'medium' as const, source: 'default' as const },
      categoryCode: 'LOGICIELS',
      rsCode: null,
      missing: [],
      unsure: [],
      ready: true,
    },
  };

  it('W-709 a row shows the supplier and the amount', async () => {
    renderApp(
      '/gerant/documents',
      server(fresh({ inbox: [doc({ ...ready, originalName: 'IMG_0042.jpg' })] })),
    );
    const row = await screen.findByRole('button', { name: /Café des Arts/ });
    expect(row).toHaveTextContent('12,500 DT');
    expect(row).toHaveTextContent('IMG_0042.jpg');
  });

  it('W-710 with automatic reading on, a new receipt is read', async () => {
    const state = fresh({ aiEnabled: true, afterRead: ready });
    renderApp('/gerant/documents', server(state));
    const user = userEvent.setup();
    await screen.findByText(/Rien à traiter/);
    await user.upload(
      screen.getByLabelText('Ajouter un document'),
      file('photo.jpg', 'image/jpeg'),
    );
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/new/read'))).toBe(true));
    expect(await screen.findByRole('region', { name: 'À valider' })).toHaveTextContent(
      'Café des Arts',
    );
  });

  it('W-729 a reading that lands after the form is shown turns it into the card', async () => {
    let release!: () => void;
    const state = fresh({
      aiEnabled: true,
      afterRead: ready,
      readGate: new Promise<void>((r) => (release = r)),
    });
    renderApp('/gerant/documents', server(state));
    const user = userEvent.setup();
    await screen.findByText(/Rien à traiter/);
    await user.upload(
      screen.getByLabelText('Ajouter un document'),
      file('photo.jpg', 'image/jpeg'),
    );
    // The unread photo is shown first, with the form.
    expect(await screen.findByRole('textbox', { name: 'Fournisseur' })).toHaveValue('');
    release();
    expect(await screen.findByRole('region', { name: 'À valider' })).toHaveTextContent(
      'Café des Arts',
    );
  });

  it('W-711 a failed reading says so and leaves the form', async () => {
    const state = fresh({ aiEnabled: true, readFails: true });
    renderApp('/gerant/documents', server(state));
    const user = userEvent.setup();
    await screen.findByText(/Rien à traiter/);
    await user.upload(
      screen.getByLabelText('Ajouter un document'),
      file('photo.jpg', 'image/jpeg'),
    );
    expect(await screen.findByText('Lecture impossible, complétez à la main')).toBeInTheDocument();
    expect(await screen.findByLabelText('Fournisseur')).toBeInTheDocument();
  });

  it('W-712 nothing is read when automatic reading is off', async () => {
    const state = fresh();
    renderApp('/gerant/documents', server(state));
    const user = userEvent.setup();
    await screen.findByText(/Rien à traiter/);
    await user.upload(
      screen.getByLabelText('Ajouter un document'),
      file('photo.jpg', 'image/jpeg'),
    );
    await screen.findByText('Document ajouté');
    expect(state.calls.some((c) => c.url.endsWith('/read'))).toBe(false);
  });

  it('W-713 the attach list filters by supplier and amount', async () => {
    const other: MissingDocument = {
      ...missingItem,
      id: 'b2',
      kind: 'bank_line',
      label: 'PRLV STEG',
      amount: '87.400',
      entryNumber: null,
    };
    const state = fresh({ inbox: [doc()], missing: [missingItem, other] });
    renderApp('/gerant/documents', server(state));
    const user = userEvent.setup();
    const sheet = await screen.findByRole('region', { name: 'Ce document' });
    await user.type(within(sheet).getByLabelText('Justifie'), 'steg');
    const results = () =>
      within(within(sheet).getByRole('listbox', { name: /sans justificatif/ })).getAllByRole(
        'option',
      );
    expect(results()).toHaveLength(1);
    await user.clear(within(sheet).getByLabelText('Justifie'));
    await user.type(within(sheet).getByLabelText('Justifie'), '120');
    const options = results();
    expect(options).toHaveLength(1);
    await user.click(options[0]!);
    await user.click(within(sheet).getByRole('button', { name: 'Joindre' }));
    await waitFor(() =>
      expect(state.calls.find((c) => c.url.endsWith('/d1/link'))?.body).toEqual({ entryId: 'e9' }),
    );
  });
});
