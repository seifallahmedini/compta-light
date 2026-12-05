import { apiClient, collaborator, comptableWithFirm } from '../fixtures/firm';
import { expect, test } from '../fixtures/tenant';

test('E-511 a firm runs its clients; a collaborator sees only the files given to them', async ({
  page,
  browser,
  tenant: _t,
}) => {
  await comptableWithFirm(page);

  // First client from the portfolio, straight into its opening balances.
  await page.getByRole('button', { name: 'Nouveau dossier client' }).first().click();
  await page.getByLabel('Raison sociale').fill('Atelier Zitouna');
  await page.getByLabel('Matricule fiscal').fill('4567891/D/A/M/000');
  await page.getByRole('button', { name: 'Créer le dossier' }).click();
  await expect(page.getByRole('heading', { name: 'Soldes d’ouverture' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Dossier en cours' })).toContainText(
    'Atelier Zitouna',
  );
  await page.getByRole('combobox', { name: 'Compte, ligne 1' }).fill('5321');
  await page.getByRole('combobox', { name: 'Compte, ligne 1' }).press('Enter');
  await page.getByRole('textbox', { name: 'Débit, ligne 1' }).fill('10000');
  await page.getByRole('combobox', { name: 'Compte, ligne 2' }).fill('1011');
  await page.getByRole('combobox', { name: 'Compte, ligne 2' }).press('Enter');
  await page.getByRole('textbox', { name: 'Crédit, ligne 2' }).fill('10000');
  await page.getByRole('textbox', { name: 'Crédit, ligne 2' }).press('Tab');
  await expect(page.getByText('Équilibré')).toBeVisible();
  await page.getByRole('button', { name: 'Enregistrer les soldes d’ouverture' }).click();
  await expect(page.getByRole('heading', { name: /^OD-\d{4}-0001$/ })).toBeVisible();

  // A second client, back on the portfolio.
  await page
    .getByRole('region', { name: 'Dossier en cours' })
    .getByRole('link', { name: 'Portefeuille' })
    .click();
  await apiClient(page, 'Boulangerie El Manar');
  await page.reload();
  const table = page.getByRole('table', { name: 'Dossiers clients' });
  await expect(table.getByRole('row')).toHaveCount(3);

  // A collaborator, given the first client only.
  const sami = await collaborator(page, browser);
  await expect(sami.page.getByText('Aucun dossier ne vous est encore attribué')).toBeVisible();
  await page.goto('/cabinet/equipe');
  await page.getByRole('checkbox', { name: 'Sami Trabelsi sur Atelier Zitouna' }).check();
  await expect(page.getByText('Accès mis à jour pour Atelier Zitouna')).toBeVisible();

  await sami.page.reload();
  const theirs = sami.page.getByRole('table', { name: 'Dossiers clients' });
  await expect(theirs.getByRole('row')).toHaveCount(2);
  await expect(theirs).toContainText('Atelier Zitouna');
  await expect(theirs).not.toContainText('Boulangerie');
  await sami.page.getByRole('button', { name: 'Ouvrir le dossier Atelier Zitouna' }).click();
  await expect(sami.page.getByRole('region', { name: 'Dossier en cours' })).toContainText(
    'Atelier Zitouna',
  );
  await sami.context.close();
});

test('E-512 taking a client out of the portfolio cuts access at once', async ({
  page,
  browser,
  tenant: _t,
}) => {
  await comptableWithFirm(page, 'Cabinet Sortie');
  const tenantId = await apiClient(page, 'Client Sortant');
  const sami = await collaborator(page, browser);
  await page.request.put(`/api/firm/clients/${tenantId}/assignees`, {
    data: { userIds: [(await (await sami.page.request.get('/api/auth/me')).json()).user.id] },
  });
  await sami.page.reload();
  await sami.page.getByRole('button', { name: 'Ouvrir le dossier Client Sortant' }).click();
  await expect(sami.page.getByRole('region', { name: 'Dossier en cours' })).toBeVisible();

  // The admin ends the link from inside the file.
  await page.goto('/cabinet');
  await page.getByRole('button', { name: 'Ouvrir le dossier Client Sortant' }).click();
  const banner = page.getByRole('region', { name: 'Dossier en cours' });
  await banner.getByRole('button', { name: 'Retirer du portefeuille' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer du portefeuille' }).click();
  await expect(page.getByRole('heading', { name: 'Portefeuille' })).toBeVisible();
  await expect(page.getByText('Aucun dossier client pour l’instant')).toBeVisible();

  // The collaborator's open tab no longer reaches the company.
  await sami.page.getByRole('link', { name: 'Tiers' }).click();
  await expect(sami.page).toHaveURL(/\/connexion/);
  await sami.context.close();
});
