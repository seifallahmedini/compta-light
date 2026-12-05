import { fileURLToPath } from 'node:url';
import { expect, test } from '../fixtures/tenant';

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

test('E-026-01 import a BIAT statement, then the same month again: only new operations are added', async ({
  page,
  tenant,
}) => {
  void tenant;
  await page.goto('/');
  await page.getByRole('link', { name: 'Banque' }).click();
  await page.locator('input[type=file]').setInputFiles(fixture('biat-tnd-synthetique.pdf'));

  const card = page.getByRole('article', { name: 'biat-tnd-synthetique.pdf' });
  await expect(card).toContainText('Nouveau compte bancaire');
  await expect(card).toContainText('2 307,900 TND');
  await card.getByRole('combobox', { name: 'Compte comptable' }).fill('5321');
  await card.getByRole('combobox', { name: 'Compte comptable' }).press('Tab');
  await card.getByRole('button', { name: 'Importer 3 opérations' }).click();

  await expect(page.getByText('3 opérations importées.')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'BIAT TND 5678' })).toContainText(
    '3 opérations à rapprocher',
  );
  await expect(page.getByRole('table')).toContainText('PRLV STEG FACTURE 0322');

  // The same statement again is recognised.
  await page.locator('input[type=file]').setInputFiles(fixture('biat-tnd-synthetique.pdf'));
  await expect(page.getByRole('alert')).toContainText('Ce relevé a déjà été importé');
});
