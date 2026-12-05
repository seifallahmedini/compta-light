import { expect, test } from '../fixtures/tenant';
import { seedLedger } from '../fixtures/ledger';

test('E-018-01 balance → grand livre → entry, and a CSV download for Excel', async ({
  page,
  tenant,
}) => {
  void tenant;
  const { year } = await seedLedger(page.request);

  await page.goto('/');
  await page.getByRole('link', { name: 'Balance générale' }).click();
  await expect(page.getByText('Débit et crédit égaux')).toBeVisible();
  const clients = page.getByRole('row', { name: /4111/ });
  await expect(clients).toContainText('3 570,000');

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Exporter en CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`balance_${year}-01-01_${year}-12-31.csv`);
  const pdf = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Exporter en PDF' }).click();
  expect((await pdf).suggestedFilename()).toBe(`balance_${year}-01-01_${year}-12-31.pdf`);

  await page.getByRole('link', { name: 'Ouvrir le grand livre du compte 4111' }).click();
  await expect(page.getByRole('heading', { name: 'Grand livre' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Total et solde final/ })).toContainText(
    '1 190,000 D',
  );

  await page.getByRole('link', { name: `Ouvrir l’écriture BQ-${year}-0001` }).click();
  await expect(page.getByRole('heading', { name: `BQ-${year}-0001` })).toBeVisible();

  await page.getByRole('link', { name: 'Journaux' }).click();
  await page.getByRole('button', { name: 'VT' }).click();
  await expect(page.getByText('2 écritures')).toBeVisible();
});
