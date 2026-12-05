import { expect, test } from '../fixtures/tenant';

test('E-022-01 quick sale at 19 % with timbre: post it and find it in the VT journal', async ({
  page,
  tenant,
}) => {
  void tenant;
  const year = new Date().getFullYear();
  await page.request.post('/api/fiscal-years', { data: { year } });

  await page.goto('/ecritures');
  await page.getByRole('link', { name: 'Saisir une facture' }).click();
  await page.getByLabel('N° de facture').fill('F-2026-118');
  await page.getByRole('combobox', { name: 'Client' }).fill('Société Dar El Kitab');
  await page.getByRole('option', { name: 'Créer « Société Dar El Kitab »' }).click();
  await page
    .getByRole('dialog')
    .getByLabel(/Matricule fiscal/)
    .fill('1234567R/A/M/000');
  await page.getByRole('dialog').getByRole('button', { name: 'Ajouter le tiers' }).click();
  await expect(page.getByRole('combobox', { name: 'Client' })).toHaveValue('Société Dar El Kitab');

  await page.getByRole('textbox', { name: 'Désignation, Ligne 1' }).fill('Mise en page catalogue');
  await page.getByRole('textbox', { name: 'Montant HT, Ligne 1' }).fill('1 000');
  const preview = page.getByRole('table', { name: 'Écriture générée' });
  await expect(preview).toContainText('1 191,000');
  await expect(preview).toContainText('436711');

  await page.getByRole('button', { name: 'Comptabiliser' }).click();
  await expect(page.getByRole('heading', { name: `VT-${year}-0001` })).toBeVisible();
  await expect(page.getByText('Facture F-2026-118 Société Dar El Kitab')).toBeVisible();

  await page.getByRole('link', { name: 'Journaux' }).click();
  await page.getByRole('button', { name: 'VT' }).click();
  await expect(page.getByText('1 écriture')).toBeVisible();
  await expect(page.getByRole('table')).toContainText('Mise en page catalogue');
});
