import { randomUUID } from 'node:crypto';
import { expect, type Browser, type Page } from '@playwright/test';

/**
 * The signed-in test company's user (from the `tenant` fixture: no sign-up, which is rate
 * limited) creates their firm from the user menu.
 */
export async function comptableWithFirm(page: Page, firmName = 'Cabinet Ben Ali') {
  await page.goto('/');
  await page.getByRole('button', { name: 'Mon compte' }).click();
  await page.getByRole('button', { name: 'Créer mon cabinet' }).click();
  await page.getByLabel('Nom du cabinet').fill(firmName);
  await page.getByRole('button', { name: 'Créer le cabinet' }).click();
  await expect(page.getByRole('heading', { name: 'Portefeuille' })).toBeVisible();
}

/** A client file created through the API (the firm session is the page's). */
export async function apiClient(page: Page, name: string, mf = '7654321/C/A/M/000') {
  const res = await page.request.post('/api/firm/clients', {
    data: { name, matriculeFiscal: mf, fiscalYear: new Date().getFullYear() },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return (await res.json()).tenantId as string;
}

/** Invites a collaborator from the team page and accepts in a separate browser context. */
export async function collaborator(page: Page, browser: Browser, fullName = 'Sami Trabelsi') {
  const email = `collab-${randomUUID().slice(0, 8)}@cabinet.tn`;
  await page.goto('/cabinet/equipe');
  await page.getByLabel('Adresse e-mail du collaborateur').fill(email);
  await page.getByRole('button', { name: 'Créer un lien d’invitation' }).click();
  const link = await page.getByRole('textbox', { name: `Lien prêt pour ${email}` }).inputValue();
  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto(new URL(link).pathname);
  await other.getByLabel('Nom complet').fill(fullName);
  await other.getByLabel('Choisissez un mot de passe').fill('correct-horse-battery');
  await other.getByRole('button', { name: /^Rejoindre/ }).click();
  await expect(other.getByRole('heading', { name: 'Portefeuille' })).toBeVisible();
  return { page: other, context, email, fullName };
}
