import { fileURLToPath } from 'node:url';
import type { APIRequestContext } from '@playwright/test';
import { expect, test } from '../fixtures/tenant';

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

async function postedSale(
  request: APIRequestContext,
  partner: string,
  ht: string,
  taxCode = 'TVA19',
) {
  const accounts: { id: string; code: string }[] = await (
    await request.get('/api/accounts')
  ).json();
  const p = await (
    await request.post('/api/partners', { data: { kind: 'client', name: partner } })
  ).json();
  const draft = await (
    await request.post('/api/entries/quick', {
      data: {
        kind: 'sale',
        date: '2027-03-01',
        reference: `F-${partner.slice(0, 4).toUpperCase()}`,
        partnerId: p.id,
        lines: [{ accountId: accounts.find((a) => a.code === '705')!.id, ht, taxCode }],
      },
    })
  ).json();
  return (await (await request.post(`/api/entries/${draft.id}/post`)).json()) as { number: string };
}

async function importStatement(
  page: import('@playwright/test').Page,
  file: string,
  ledger: string,
) {
  await page.locator('input[type=file]').setInputFiles(fixture(file));
  const card = page.getByRole('article', { name: file });
  await card.getByRole('combobox', { name: 'Compte comptable' }).fill(ledger);
  await card.getByRole('combobox', { name: 'Compte comptable' }).press('Tab');
  await card.getByRole('button', { name: /Importer/ }).click();
  await expect(card).toBeHidden();
}

test('E-027-01 match a customer payment and book bank fees from the statement', async ({
  page,
  tenant,
}) => {
  void tenant;
  await page.request.post('/api/fiscal-years', { data: { year: 2027 } });
  const sale = await postedSale(page.request, 'Atelier Ben Salah', '970'); // TTC 1 154,300

  await page.goto('/banque');
  await importStatement(page, 'biat-tnd-synthetique.pdf', '5321');

  const row = page.getByRole('row', { name: /ATELIER BEN SALAH/ });
  await row.getByRole('button', { name: 'Rapprocher' }).click();
  const panel = page.getByRole('complementary', { name: 'Rapprocher l’opération' });
  await expect(panel.getByRole('checkbox', { name: /Atelier Ben Salah/ }).first()).toBeChecked();
  await expect(panel).toContainText('Même montant');
  await panel.getByRole('button', { name: 'Rapprocher et comptabiliser' }).click();
  await expect(page.getByText(/Opération rapprochée : BQ-2027-0001/)).toBeVisible();

  const fees = page.getByRole('row', { name: /COMMISSION TENUE DE COMPTE/ });
  await fees.getByRole('button', { name: 'Rapprocher' }).click();
  await expect(panel.getByRole('tab', { name: 'Autre compte', selected: true })).toBeVisible();
  await expect(panel.getByRole('combobox', { name: 'Compte' })).toHaveValue(/^6278 /);
  await expect(panel.getByLabel('TVA incluse')).toHaveValue('TVA19');
  await panel.getByRole('button', { name: 'Passer l’écriture' }).click();
  await expect(page.getByText(/Opération rapprochée : BQ-2027-0002/)).toBeVisible();

  // The customer account is settled: the grand livre of 4111 ends at zero.
  await page.goto('/etats/grand-livre');
  await page.getByRole('combobox', { name: 'Compte' }).fill('4111');
  await page.getByRole('combobox', { name: 'Compte' }).press('Tab');
  await expect(page.getByRole('row', { name: /Total et solde final/ })).toContainText('0,000');
  await expect(page.getByRole('table')).toContainText(sale.number);
});
