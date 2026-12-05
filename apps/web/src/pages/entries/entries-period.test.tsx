import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { me, renderApp } from '../../test/render';

const year = {
  id: 'y',
  year: 2027,
  startDate: '2027-01-01',
  endDate: '2027-12-31',
  periods: Array.from({ length: 12 }, (_, i) => ({
    id: `p${i + 1}`,
    month: i + 1,
    startDate: `2027-${String(i + 1).padStart(2, '0')}-01`,
    endDate: `2027-${String(i + 1).padStart(2, '0')}-28`,
    status: 'open',
  })),
};
const summary = (i: number) => ({
  id: `e${i}`,
  journal: { id: 'j', code: 'OD', label: 'Opérations diverses' },
  number: null,
  date: '2027-03-01',
  label: `Écriture ${i}`,
  status: 'draft',
  totalDebit: '1.000',
  totalCredit: '1.000',
  reversedById: null,
  reversesEntryId: null,
});

describe('entries list (review fix)', () => {
  it('filters by period and says when the list is cut at 300', async () => {
    const { fetchMock } = renderApp('/ecritures', (url) => {
      if (url.endsWith('/auth/me')) return { status: 200, body: me };
      if (url.endsWith('/journals')) return { status: 200, body: [] };
      if (url.endsWith('/fiscal-years')) return { status: 200, body: [year] };
      if (url.includes('/entries'))
        return { status: 200, body: Array.from({ length: 300 }, (_, i) => summary(i)) };
      return { status: 404, body: { status: 404 } };
    });
    expect(
      await screen.findByText(/Seules les 300 écritures les plus récentes/),
    ).toBeInTheDocument();
    const select = screen.getByRole('combobox', { name: 'Période' });
    await waitFor(() => expect(select.querySelectorAll('option').length).toBeGreaterThan(1));
    const march = [...select.querySelectorAll('option')].find((o) => /mars/i.test(o.textContent!))!;
    await userEvent.selectOptions(select, march);
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([u]) => /from=2027-03-01.*to=2027-03-28/.test(String(u))),
      ).toBe(true),
    );
  });
});
