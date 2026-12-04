import { expect, test } from '../fixtures/tenant';

test('E-016-01 create an OD entry, fix the imbalance, post it and find it in the list', async ({
  page,
  tenant,
}) => {
  void tenant;
  const year = new Date().getFullYear();
  const opened = await page.request.post('/api/fiscal-years', { data: { year } });
  expect(opened.ok()).toBeTruthy();

  await page.goto('/ecritures');
  await page.getByRole('link', { name: 'Nouvelle écriture' }).first().click();

  await page.getByLabel('Libellé', { exact: true }).fill('Honoraires janvier');
  const line = async (n: number, code: string, side: 'Débit' | 'Crédit', amount: string) => {
    const account = page.getByRole('combobox', { name: `Compte, Ligne ${n}` });
    await account.fill(code);
    await account.press('Tab');
    const field = page.getByRole('textbox', { name: `${side}, Ligne ${n}` });
    await field.fill(amount);
    await field.press('Tab');
  };
  await line(1, '4111', 'Débit', '1 190');
  await line(2, '705', 'Crédit', '1 000');

  await expect(page.getByText('Écart 190,000 DT')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Comptabiliser' })).toBeDisabled();

  await page.getByRole('button', { name: 'Ajouter une ligne' }).click();
  await expect(page.getByRole('textbox', { name: 'Crédit, Ligne 3' })).toHaveValue('190,000');
  await page.getByRole('combobox', { name: 'Compte, Ligne 3' }).fill('436711');
  await page.getByRole('combobox', { name: 'Compte, Ligne 3' }).press('Tab');

  await expect(page.getByText('Équilibrée')).toBeVisible();
  await page.getByRole('button', { name: 'Comptabiliser' }).click();

  const number = new RegExp(`^OD-${year}-0001$`);
  await expect(page.getByRole('heading', { name: number })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Extourner' })).toBeVisible();

  await page.getByRole('link', { name: 'Écritures', exact: true }).click();
  const row = page.getByRole('row', { name: /Honoraires janvier/ });
  await expect(row).toContainText(`OD-${year}-0001`);
  await expect(row).toContainText('1 190,000');
  await expect(row).toContainText('Comptabilisée');
});
