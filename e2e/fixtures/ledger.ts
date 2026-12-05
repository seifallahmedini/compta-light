import type { APIRequestContext } from '@playwright/test';

type Line = [code: string, debit: string | null, credit: string | null];

/** Opens the current fiscal year and posts a few realistic entries through the API. */
export async function seedLedger(request: APIRequestContext) {
  const year = new Date().getFullYear();
  await request.post('/api/fiscal-years', { data: { year } });
  const accounts: { id: string; code: string }[] = await (
    await request.get('/api/accounts')
  ).json();
  const journals: { id: string; code: string }[] = await (
    await request.get('/api/journals')
  ).json();
  const account = (code: string) => accounts.find((a) => a.code === code)!.id;
  const journal = (code: string) => journals.find((j) => j.code === code)!.id;

  const post = async (j: string, date: string, label: string, lines: Line[]) => {
    const created = await request.post('/api/entries', {
      data: {
        journalId: journal(j),
        date,
        label,
        lines: lines.map(([code, debit, credit]) => ({ accountId: account(code), debit, credit })),
      },
    });
    if (!created.ok()) throw new Error(await created.text());
    const posted = await request.post(`/api/entries/${(await created.json()).id}/post`);
    if (!posted.ok()) throw new Error(await posted.text());
  };

  const d = (m: number, day: number) =>
    `${year}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  await post('VT', d(1, 8), 'Facture F-001, Société Dar El Kitab', [
    ['4111', '2380', null],
    ['705', null, '2000'],
    ['436711', null, '380'],
  ]);
  await post('AC', d(1, 12), 'Loyer bureau janvier', [
    ['613', '800', null],
    ['43666', '152', null],
    ['4011', null, '952'],
  ]);
  await post('BQ', d(1, 25), 'Règlement F-001', [
    ['5321', '2380', null],
    ['4111', null, '2380'],
  ]);
  await post('VT', d(2, 3), 'Facture F-002, Atelier Ben Salah', [
    ['4111', '1190', null],
    ['705', null, '1000'],
    ['436711', null, '190'],
  ]);
  await post('BQ', d(2, 10), 'Paiement loyer janvier', [
    ['4011', '952', null],
    ['5321', null, '952'],
  ]);
  return { year };
}
