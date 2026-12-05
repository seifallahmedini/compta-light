import { fileURLToPath } from 'node:url';
import { expect, test } from '../fixtures/tenant';

const fixture = (name: string) =>
  fileURLToPath(new URL(`../../packages/domain/test/fixtures/teif/${name}`, import.meta.url));

test('E-025-01 upload a TEIF file, check it, post the purchase, find the original file', async ({
  page,
  tenant,
}) => {
  void tenant;
  await page.request.post('/api/fiscal-years', { data: { year: 2027 } });

  await page.goto('/ecritures');
  await page.getByRole('link', { name: 'Importer des factures' }).click();
  await page.locator('input[type=file]').setInputFiles(fixture('v188-simple.xml'));

  const card = page.getByRole('article', { name: 'GARAGE AUTO LAC SARL, FA-2026-0417' });
  await expect(card).toContainText('Nouveau fournisseur');
  await expect(card).toContainText('72 950,000');
  const account = card.getByRole('combobox', { name: /Compte de charges/ });
  await account.fill('615');
  await account.press('Tab');
  await card.getByRole('button', { name: 'Comptabiliser' }).click();
  await expect(card).toContainText('Comptabilisée : AC-2027-0001');

  // The same file again is refused with a reason.
  await page.locator('input[type=file]').setInputFiles(fixture('v188-simple.xml'));
  await expect(page.getByRole('alert').first()).toContainText('Ce fichier a déjà été importé');

  await card.getByRole('link', { name: 'Ouvrir l’écriture' }).click();
  await expect(page.getByRole('heading', { name: 'AC-2027-0001' })).toBeVisible();
  await expect(page.getByText('Facture importée depuis El Fatoora.')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Télécharger le fichier XML d’origine' }).click();
  expect((await download).suggestedFilename()).toBe('v188-simple.xml');

  // The supplier now exists, with 615 as its usual account.
  await page.getByRole('link', { name: 'Tiers' }).click();
  await page.getByRole('button', { name: 'GARAGE AUTO LAC SARL' }).click();
  await expect(
    page.getByRole('dialog').getByRole('combobox', { name: 'Compte de charges habituel' }),
  ).toHaveValue(/^615 /);
});
