import { readFileSync } from 'node:fs';
import { expect, test } from '../fixtures/tenant';
import { asOwner, currentYear, ownerFile, seedOwnerYear } from '../fixtures/owner';

test('E-601 the owner drops a PDF invoice, confirms it, and it is booked', async ({
  page,
  tenant: _t,
}) => {
  await seedOwnerYear(page);
  await asOwner(page, '/gerant/documents');
  const nav = page.getByRole('navigation', { name: 'Navigation principale' });
  await expect(nav.getByRole('link')).toHaveText([
    'Accueil',
    'Documents',
    'Mois',
    'Impôts',
    'Mon comptable',
  ]);

  await page.getByLabel('Ajouter un document').setInputFiles(ownerFile('facture-papeterie.pdf'));
  await expect(page.getByText('Document ajouté')).toBeVisible();
  const sheet = page.getByRole('region', { name: 'Ce document' });
  // The read values come as a card first (owner-ai-assist); the full form is one tap away.
  await sheet
    .getByRole('region', { name: 'À valider' })
    .getByRole('button', { name: 'Modifier' })
    .click();
  await expect(sheet.getByLabel('Date de la facture')).toHaveValue(`${currentYear()}-11-18`);
  await expect(sheet.getByLabel('Timbre fiscal de 1 dinar compris')).toBeChecked();
  await expect(sheet.getByText('Soit 100,000 HT et 19,000 de TVA')).toBeVisible();
  // Read from the PDF now (supplier and number); checked, not typed.
  await expect(sheet.getByRole('textbox', { name: 'Fournisseur' })).toHaveValue('Papeterie du Lac');
  await expect(sheet.getByLabel('Numéro de la facture')).toHaveValue('PL-2026-0412');
  await sheet.getByRole('button', { name: 'Enregistrer la dépense' }).click();
  await expect(page.getByText('Document enregistré en comptabilité')).toBeVisible();
  await expect(page.getByText(/Rien à traiter/)).toBeVisible();

  await page.getByRole('tab', { name: 'Classés' }).click();
  await page.getByRole('link', { name: 'Voir l’écriture' }).click();
  await expect(page.getByText(/Facture fournisseur PL-2026-0412/).first()).toBeVisible();
});

test('E-602 the owner gives last year’s tax and sees the instalments and what to set aside', async ({
  page,
  tenant: _t,
}) => {
  await seedOwnerYear(page, { previousIs: false });
  await asOwner(page, '/gerant/impots');
  await expect(page.getByRole('region', { name: 'À mettre de côté' })).toBeVisible();
  await page.getByRole('button', { name: 'Indiquer l’impôt de l’an dernier' }).click();
  await page.getByRole('dialog').getByLabel('Montant de l’impôt').fill('8000');
  await page.getByRole('button', { name: 'Enregistrer le montant' }).click();
  await expect(page.getByText('Montant enregistré')).toBeVisible();
  await expect(page.getByText('Acompte n° 3', { exact: true })).toBeVisible();
  await expect(page.getByText(/Trois fois 30 %.*8 000,000 DT/)).toBeVisible();
});

test('E-603 the owner downloads the year pack', async ({ page, tenant: _t }) => {
  await seedOwnerYear(page);
  await asOwner(page, '/gerant/comptable');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: `Télécharger le dossier ${currentYear()}` }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(new RegExp(`_${currentYear()}\\.zip$`));
  const bytes = readFileSync((await file.path())!);
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  expect(bytes.includes(Buffer.from('lisez-moi.txt'))).toBe(true);
  await expect(page.getByText('Dossier téléchargé')).toBeVisible();
});
