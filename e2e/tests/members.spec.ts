import { expect, test } from '../fixtures/tenant';
import { seedLedger } from '../fixtures/ledger';

test('E-030-01 the owner invites an accountant, who joins and sees the same entries', async ({
  page,
  browser,
  tenant,
}) => {
  void tenant;
  await seedLedger(page.request);

  await page.goto('/membres');
  const invite = page.getByRole('region', { name: 'Inviter votre expert-comptable' });
  const email = `leila.${Date.now()}@cabinet.tn`;
  await invite.getByLabel('Adresse e-mail').fill(email);
  await invite.getByRole('button', { name: 'Créer le lien' }).click();
  const ready = page.getByRole('region', { name: `Lien pour ${email}` });
  const link = await ready.getByRole('textbox').inputValue();
  expect(link).toMatch(/\/invitation\/[\w-]{40,}$/);
  await ready.getByRole('button', { name: 'Terminé' }).click();
  await expect(page.getByText(email)).toBeVisible(); // pending

  // The accountant, in another browser.
  const other = await browser.newContext();
  const acc = await other.newPage();
  await acc.goto(link);
  await expect(acc.getByRole('heading', { name: /^Rejoindre / })).toBeVisible();
  await acc.getByLabel('Nom complet').fill('Leïla Ben Amor');
  await acc.getByLabel('Choisissez un mot de passe').fill('un-mot-de-passe-solide');
  await acc.getByRole('button', { name: /^Rejoindre / }).click();
  await expect(acc.getByRole('heading', { name: /Bonjour|Tableau de bord/ })).toBeVisible();

  await acc.goto('/ecritures');
  await expect(acc.getByText('Facture F-001, Société Dar El Kitab')).toBeVisible();
  await acc.goto('/membres');
  await expect(acc.getByText('Seul le gérant peut inviter ou retirer des membres.')).toBeVisible();

  // The link works once.
  const again = await (await browser.newContext()).newPage();
  await again.goto(link);
  await expect(again.getByRole('heading', { name: 'Invitation expirée' })).toBeVisible();

  // The owner sees the accountant and can remove them.
  await page.reload();
  await page.getByRole('button', { name: 'Retirer l’accès de Leïla Ben Amor' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer l’accès' }).click();
  await expect(page.getByText('Leïla Ben Amor n’a plus accès à la société.')).toBeVisible();
  await acc.reload();
  await expect(acc).toHaveURL(/\/connexion/);
  await other.close();
});
