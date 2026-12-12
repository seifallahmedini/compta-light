import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';

export const ownerFile = (name: string) =>
  fileURLToPath(new URL(`./owner/${name}`, import.meta.url));

/** The owner's current fiscal year (the e2e API uses the real date). */
export const currentYear = () => new Date().getFullYear();

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * A year of a small IT services company, entered through the API: monthly sales (one client
 * withholds 3 %), a few purchases without documents, the June instalment, and last year's IS.
 */
export async function seedOwnerYear(page: Page, opts: { previousIs?: boolean } = {}) {
  const year = currentYear();
  const months = new Date().getMonth(); // complete months before this one
  expect((await page.request.post('/api/fiscal-years', { data: { year } })).ok()).toBe(true);
  const accounts = (await (await page.request.get('/api/accounts')).json()) as {
    id: string;
    code: string;
  }[];
  const acc = (code: string) => accounts.find((a) => a.code === code)!.id;
  const journals = (await (await page.request.get('/api/journals')).json()) as {
    id: string;
    code: string;
  }[];
  const posted = async (url: string, data: object) => {
    const res = await page.request.post(url, { data });
    expect(res.ok(), await res.text()).toBe(true);
    const { id } = (await res.json()) as { id: string };
    expect((await page.request.post(`/api/entries/${id}/post`)).ok()).toBe(true);
  };
  for (let m = 1; m <= Math.max(1, months); m++) {
    await posted('/api/entries/quick', {
      kind: 'sale',
      date: `${year}-${pad(m)}-10`,
      reference: `FV-${year}-${pad(m)}`,
      partnerName: m % 2 ? 'Banque du Lac' : 'Clinique Les Jasmins',
      lines: [{ accountId: acc('706'), ht: m % 2 ? '9500' : '6200', taxCode: 'TVA19' }],
      stamp: '1',
      rsCode: m % 2 ? 'RS_HON_3' : null,
    });
  }
  for (const [m, ref, who, ht] of [
    [2, 'TT-88120', 'Tunisie Télécom', '180'],
    [5, 'SC-2210', 'SmartCloud Hébergement', '1450'],
    [9, 'LO-0901', 'Loyer bureau Lac 2', '1100'],
  ] as const) {
    if (m > months) continue;
    await posted('/api/entries/quick', {
      kind: 'purchase',
      date: `${year}-${pad(m)}-15`,
      reference: ref,
      partnerName: who,
      lines: [{ accountId: acc('604'), ht, taxCode: 'TVA19' }],
      stamp: '1',
    });
  }
  if (months >= 6) {
    const od = journals.find((j) => j.code === 'OD')!.id;
    await posted('/api/entries', {
      journalId: od,
      date: `${year}-06-28`,
      label: 'Acompte provisionnel n° 1',
      lines: [
        { accountId: acc('4342'), debit: '2400', credit: null },
        { accountId: acc('5321'), debit: null, credit: '2400' },
      ],
    });
  }
  if (opts.previousIs === false) return;
  const years = (await (await page.request.get('/api/fiscal-years')).json()) as {
    id: string;
    year: number;
  }[];
  const fy = years.find((y) => y.year === year)!.id;
  expect(
    (
      await page.request.put(`/api/fiscal-years/${fy}/previous-is`, {
        data: { previousIs: '8000' },
      })
    ).ok(),
  ).toBe(true);
}

/** Drops a file into the Documents inbox through the API. */
export async function uploadDocument(page: Page, name: string, mimeType: string) {
  const { readFileSync } = await import('node:fs');
  const res = await page.request.post('/api/documents', {
    multipart: { file: { name, mimeType, buffer: readFileSync(ownerFile(name)) } },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return (await res.json()) as { id: string };
}

/** The owner view: the e2e default is the accountant's, see playwright.config.ts. */
export async function asOwner(page: Page, path: string) {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('compta-view', 'owner'));
  await page.goto(path);
}
