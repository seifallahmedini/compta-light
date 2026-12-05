import { fileURLToPath } from 'node:url';
import { signUpExempleSarl } from '../fixtures/exemple';
import { expect, test } from '../fixtures/tenant';

const fixture = (name: string) =>
  fileURLToPath(new URL(`../fixtures/month-end/${name}`, import.meta.url));

test('E-201 a typed purchase shows its invoice while typing, and again once posted', async ({
  page,
  tenant: _t,
}) => {
  await page.request.post('/api/fiscal-years', { data: { year: 2027 } });
  await page.request.post('/api/partners', {
    data: {
      kind: 'supplier',
      name: 'Cabinet Ben Ali',
      matriculeFiscal: '1234567RAM000',
      address: 'Rue du Lac Léman, Tunis',
      rsCode: 'RS_HON_3',
    },
  });
  await page.goto('/ecritures/facture?type=achat');
  await page.getByLabel('Date de la facture').fill('2027-01-20');
  await page.getByRole('radio', { name: 'Facture' }).check({ force: true });
  await page.getByLabel('N° de facture').fill('NH-2027-004');
  await page.getByRole('combobox', { name: 'Fournisseur' }).fill('ben ali');
  await page.getByRole('combobox', { name: 'Fournisseur' }).press('Enter');
  const ht = page.getByRole('textbox', { name: 'Montant HT, Ligne 1' });
  await ht.fill('1000');
  await ht.press('Tab');

  const invoice = page.getByRole('article', { name: 'Facture NH-2027-004' });
  await expect(invoice).toContainText('Cabinet Ben Ali');
  await expect(invoice).toContainText('mille cent quatre-vingt-onze dinars');
  await expect(invoice).toContainText('Net à payer');
  await ht.fill('2000');
  await ht.press('Tab');
  await expect(invoice).toContainText('deux mille trois cent quatre-vingt-un dinars');

  await page.getByRole('button', { name: 'Comptabiliser' }).click();
  await expect(page.getByRole('heading', { name: /^AC-2027-000\d$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Voir la facture' }).click();
  const dialog = page.getByRole('dialog', { name: 'Facture NH-2027-004' });
  await expect(dialog).toContainText('Rue du Lac Léman, Tunis');
  await expect(dialog).toContainText('deux mille trois cent quatre-vingt-un dinars');
  await expect(dialog.getByText('reconstituée')).toHaveCount(0);
});

test('E-202 an El Fatoora invoice can be read before booking it and from its entry', async ({
  page,
}) => {
  await signUpExempleSarl(page);
  await page.goto('/ecritures/import');
  await page.locator('input[type=file]').setInputFiles(fixture('facture-garage-2027-01.xml'));
  const card = page.getByRole('article', { name: 'GARAGE AUTO LAC SARL, FA-2026-0417' });
  await card.getByRole('button', { name: 'Voir la facture' }).click();
  let dialog = page.getByRole('dialog', { name: 'Facture FA-2026-0417' });
  await expect(dialog).toContainText('Réparation carrosserie Hyundai i20');
  await expect(dialog).toContainText('Route de la Marsa, 2045 Tunis');
  await expect(dialog).toContainText('Référence TTN');
  await expect(dialog.getByRole('link', { name: 'Télécharger le XML' })).toHaveAttribute(
    'href',
    /\/api\/imports\/.+\/file/,
  );
  await page.keyboard.press('Escape');

  await card.getByRole('button', { name: 'Comptabiliser' }).click();
  await card.getByRole('link', { name: 'Ouvrir l’écriture' }).click();
  await expect(page.getByRole('heading', { name: /^AC-2027-000\d$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Voir la facture' }).click();
  dialog = page.getByRole('dialog', { name: 'Facture FA-2026-0417' });
  await expect(dialog).toContainText('soixante-douze mille neuf cent cinquante dinars');
  await expect(dialog).toContainText('Signée électroniquement');
});
