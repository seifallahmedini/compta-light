import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

/** A company whose MF the garage's El Fatoora invoice is addressed to, with 2027 open. */
export async function signUpExempleSarl(page: Page) {
  await page.goto('/inscription');
  await page.getByLabel('Raison sociale').fill('Société Exemple SARL');
  await page.getByLabel('Matricule fiscal').fill('7654321C/A/M/000');
  await page.getByLabel('Votre nom').fill('Seif Allah');
  await page.getByLabel('Adresse e-mail').fill(`gerant-${randomUUID().slice(0, 8)}@exemple.tn`);
  await page.getByLabel('Mot de passe', { exact: true }).fill('correct-horse-battery');
  await page.getByRole('button', { name: 'Créer l’espace' }).click();
  await expect(page.getByRole('heading', { name: /Tableau de bord/ })).toBeVisible();
  expect((await page.request.post('/api/fiscal-years', { data: { year: 2027 } })).ok()).toBe(true);
}
