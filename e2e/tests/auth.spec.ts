import { randomUUID } from 'node:crypto';
import { expect, test } from '../fixtures/tenant';

test('E-008-01 sign up, see the dashboard, log out and log back in', async ({ page }) => {
  const email = `seif-${randomUUID().slice(0, 8)}@titancore.tn`;
  const password = 'correct-horse-battery';

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible();
  await page.getByRole('link', { name: 'Créer l’espace de votre société' }).click();

  await page.getByLabel('Raison sociale').fill('TitanCore SUARL');
  await page.getByLabel('Matricule fiscal').fill('1234567A/M/A/000');
  await page.getByLabel('Votre nom').fill('Seif Allah');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Créer l’espace' }).click();

  await expect(page.getByRole('heading', { name: /Bonjour|Tableau de bord/ })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toBeVisible();
  await expect(page.getByText('1234567A/M/A/000').first()).toBeVisible();

  await page.getByRole('button', { name: 'Mon compte' }).click();
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible();

  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('heading', { name: /Bonjour|Tableau de bord/ })).toBeVisible();
});

test('the tenant fixture signs in a fresh company', async ({ page, tenant }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Bonjour|Tableau de bord/ })).toBeVisible();
  await expect(page.getByText('Utilisateur E2E')).toBeVisible();
  expect(tenant.email).toMatch(/@test.tn$/);
});
