import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';
import { signUpExempleSarl } from './exemple';

const file = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The month whose return is due next (the previous month until the 28th), as on the dashboard. */
export function monthToDeclare(now = new Date()): string {
  const d = now.getDate() > 28 ? now : new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

async function accounts(page: Page) {
  const all: { id: string; code: string }[] = await (
    await page.request.get('/api/accounts')
  ).json();
  return (code: string) => all.find((a) => a.code === code)!.id;
}

async function postQuick(page: Page, body: object, post = true) {
  const res = await page.request.post('/api/entries/quick', { data: body });
  expect(res.ok(), await res.text()).toBe(true);
  const entry = await res.json();
  if (post) expect((await page.request.post(`/api/entries/${entry.id}/post`)).ok()).toBe(true);
  return entry;
}

/**
 * A company in the middle of its month, relative to the real date: a month of sales and
 * purchases to declare (one sale still a draft), a draft this month, an El Fatoora file waiting
 * and a bank statement whose operations are not matched yet.
 */
export async function busyCompany(page: Page, opts: { blocked?: boolean } = {}) {
  await signUpExempleSarl(page);
  const month = monthToDeclare();
  const today = iso(new Date());
  for (const year of new Set([Number(month.slice(0, 4)), new Date().getFullYear()])) {
    await page.request.post('/api/fiscal-years', { data: { year } });
  }
  const account = await accounts(page);
  const journals: { id: string; code: string }[] = await (
    await page.request.get('/api/journals')
  ).json();
  const opening = await (
    await page.request.post('/api/entries', {
      data: {
        journalId: journals.find((j) => j.code === 'OD')!.id,
        date: `${month}-01`,
        label: 'Soldes d’ouverture',
        lines: [
          { accountId: account('5321'), debit: '12000', credit: null },
          { accountId: account('5411'), debit: '310', credit: null },
          { accountId: account('1011'), debit: null, credit: '12310' },
        ],
      },
    })
  ).json();
  await page.request.post(`/api/entries/${opening.id}/post`);
  const client = await (
    await page.request.post('/api/partners', {
      data: { kind: 'client', name: 'Société Dar El Kitab', matriculeFiscal: '4567891DAM000' },
    })
  ).json();
  await postQuick(page, {
    kind: 'sale',
    date: `${month}-10`,
    reference: 'FV-012',
    partnerId: client.id,
    lines: [{ accountId: account('705'), ht: '4000', taxCode: 'TVA19' }],
    stamp: '1',
  });
  await postQuick(page, {
    kind: 'purchase',
    date: `${month}-12`,
    reference: 'NH-031',
    partnerName: 'Cabinet Ben Ali',
    lines: [{ accountId: account('604'), ht: '1000', taxCode: 'TVA19' }],
    stamp: null,
    rsCode: 'RS_HON_3',
  });
  if (opts.blocked !== false) {
    await postQuick(
      page,
      {
        kind: 'sale',
        date: `${month}-25`,
        reference: 'FV-013',
        partnerId: client.id,
        lines: [{ accountId: account('705'), ht: '600', taxCode: 'TVA19' }],
        stamp: '1',
      },
      false,
    );
  }
  await postQuick(
    page,
    {
      kind: 'sale',
      date: today,
      reference: 'FV-014',
      partnerName: 'Client comptoir',
      lines: [{ accountId: account('705'), ht: '250', taxCode: 'TVA19' }],
      stamp: '1',
    },
    false,
  );

  await page.goto('/ecritures/import');
  await page
    .locator('input[type=file]')
    .setInputFiles(file('./month-end/facture-garage-2027-01.xml'));
  await page.getByRole('article', { name: /GARAGE AUTO LAC SARL/ }).waitFor();

  await page.goto('/banque');
  await page.locator('input[type=file]').setInputFiles(file('./biat-tnd-synthetique.pdf'));
  const card = page.getByRole('article', { name: 'biat-tnd-synthetique.pdf' });
  await card.getByRole('combobox', { name: 'Compte comptable' }).fill('5321');
  await card.getByRole('combobox', { name: 'Compte comptable' }).press('Tab');
  await card.getByRole('button', { name: 'Importer 3 opérations' }).click();
  await expect(page.getByText('3 opérations importées.')).toBeVisible();
  return { month };
}
