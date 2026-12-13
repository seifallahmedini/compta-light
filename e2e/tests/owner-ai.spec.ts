import { expect, test } from '../fixtures/tenant';
import { asOwner, ownerFile, seedOwnerYear, uploadDocument } from '../fixtures/owner';

/**
 * The owner flow, second pass: the home, the one-tap card, automatic reading (the e2e API runs
 * with AI_FAKE=cafe, which answers every reading with a made-up café ticket) and the tax
 * estimate in sentences.
 */

test('E-701 the owner home shows what to set aside and what to do, then leads to Documents', async ({
  page,
  tenant: _t,
}) => {
  await seedOwnerYear(page);
  await uploadDocument(page, 'facture-papeterie.pdf', 'application/pdf');
  await asOwner(page, '/');

  await expect(page.getByRole('heading', { level: 1, name: 'Mon espace' })).toBeVisible();
  const setAside = page.getByRole('region', { name: 'À mettre de côté' });
  await expect(setAside.getByText(/\d[\d\s\u202f]*,\d{3} DT/)).toBeVisible();
  await expect(setAside.getByText(/Dont le solde de l’impôt, avant le/)).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Prochaines dates' }).getByRole('listitem'),
  ).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Que faire maintenant' })).not.toBeEmpty();

  await setAside.getByRole('link', { name: 'Voir le détail' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Impôts' })).toBeVisible();
  await page.goBack();

  await page.getByRole('link', { name: '1 document à vérifier' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Documents' })).toBeVisible();
  await expect(page.getByRole('button', { name: /facture-papeterie\.pdf/ })).toBeVisible();
});

test('E-702 a PDF from a known supplier is booked with one tap', async ({ page, tenant: _t }) => {
  await seedOwnerYear(page);
  const accounts = (await (await page.request.get('/api/accounts')).json()) as {
    id: string;
    code: string;
  }[];
  const created = await page.request.post('/api/partners', {
    data: {
      kind: 'supplier',
      name: 'Papeterie du Lac',
      matriculeFiscal: '7654321C/A/M/000',
      defaultAccountId: accounts.find((a) => a.code === '606')!.id,
      defaultTaxCode: 'TVA19',
    },
  });
  expect(created.ok(), await created.text()).toBe(true);

  await asOwner(page, '/gerant/documents');
  await page.getByLabel('Ajouter un document').setInputFiles(ownerFile('facture-papeterie.pdf'));
  const card = page.getByRole('region', { name: 'À valider' });
  await expect(card.getByText('Fournisseur connu')).toBeVisible();
  await expect(card.getByText('Papeterie du Lac')).toBeVisible();
  await expect(card.getByText('120,000')).toBeVisible();
  await card.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByText('Document enregistré en comptabilité')).toBeVisible();
  await expect(page.getByText(/Rien à traiter/)).toBeVisible();

  await page.getByRole('tab', { name: 'Classés' }).click();
  await page.getByRole('link', { name: 'Voir l’écriture' }).click();
  await expect(page.getByText(/PL-2026-0412/).first()).toBeVisible();
  await expect(page.getByText('606').first()).toBeVisible();
});

test('E-703 the owner turns on automatic reading, drops a photo and validates the card', async ({
  page,
  tenant: _t,
}) => {
  await seedOwnerYear(page);
  await asOwner(page, '/gerant/documents');

  await expect(page.getByText(/Lecture automatique désactivée/)).toBeVisible();
  await page.getByRole('button', { name: 'Activer…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Activer la lecture automatique ?' });
  await expect(dialog.getByText(/chez Anthropic, aux États-Unis/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Activer la lecture automatique' }).click();
  await expect(page.getByText(/Lecture automatique activée par/)).toBeVisible();

  await page.getByLabel('Ajouter un document').setInputFiles(ownerFile('ticket-cafe.jpg'));
  const card = page.getByRole('region', { name: 'À valider' });
  await expect(card.getByText('Café des Arts')).toBeVisible();
  await expect(card.getByText('12,500')).toBeVisible();
  await card.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByText('Document enregistré en comptabilité')).toBeVisible();

  // Turning it on and the reading are both in the company history.
  await page.goto('/historique');
  await expect(page.getByText(/a activé la lecture automatique des documents/)).toBeVisible();
  await expect(page.getByText(/a fait lire automatiquement un document/)).toBeVisible();
});

test('E-704 Impôts explains the estimate in sentences and lists what to do', async ({
  page,
  tenant: _t,
}) => {
  await seedOwnerYear(page);
  await asOwner(page, '/gerant/impots');
  const plain = page.getByRole('region', { name: 'En clair' });
  await expect(plain.getByText(/votre (bénéfice|résultat)/)).toBeVisible();
  await expect(plain.getByText(/c’est (lui|l’impôt minimum)/)).toBeVisible();
  const next = page.getByRole('region', { name: 'Que faire maintenant' });
  await expect(next.getByRole('listitem').first()).toBeVisible();
});
