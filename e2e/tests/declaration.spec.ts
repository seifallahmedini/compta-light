import { expect, test } from '../fixtures/tenant';
import { seedDeclaration } from '../fixtures/declaration';

test('E-029-01 review the March summary, lock the month, then posting into it is refused', async ({
  page,
  tenant,
}) => {
  void tenant;
  const { draft } = await seedDeclaration(page.request);

  await page.goto('/declaration?mois=2027-03');
  const panel = page.getByRole('region', { name: 'Prêt à déclarer' });
  // Collected 798 + 94,500; deductible 285 + 171 + 494 = 950: a credit of 57,500.
  await expect(panel).toContainText('892,500');
  await expect(panel).toContainText('950,000');
  await expect(panel.getByText('Crédit de TVA à reporter')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Retenues à la source opérées' })).toContainText(
    'Cabinet Amri',
  );

  // The draft blocks the lock.
  await page.getByRole('button', { name: 'Clôturer mars' }).click();
  let dialog = page.getByRole('dialog', { name: 'Clôturer mars 2027 ?' });
  await dialog.getByRole('button', { name: 'Clôturer le mois' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Un brouillon est daté de ce mois');
  await dialog.getByRole('button', { name: 'Annuler' }).click();

  // Move the draft to April, then lock.
  await page.goto(`/ecritures/${draft}`);
  await page.getByLabel('Date', { exact: true }).fill('2027-04-02');
  await page.getByRole('button', { name: /Enregistrer/ }).click();
  await expect(page.getByText(/enregistré/i).first()).toBeVisible();

  await page.goto('/declaration?mois=2027-03');
  await page.getByRole('button', { name: 'Clôturer mars' }).click();
  dialog = page.getByRole('dialog', { name: 'Clôturer mars 2027 ?' });
  await dialog.getByRole('button', { name: 'Clôturer le mois' }).click();
  await expect(page.getByText(/Clôturé le .* : montants déclarés par vous/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rouvrir le mois' })).toBeVisible();

  // Posting the April draft back into March is refused with a message.
  await page.goto(`/ecritures/${draft}`);
  await page.getByLabel('Date', { exact: true }).fill('2027-03-30');
  await page.getByRole('button', { name: /Enregistrer/ }).click();
  await expect(page.getByRole('alert')).toContainText('Cette période est clôturée');
});
