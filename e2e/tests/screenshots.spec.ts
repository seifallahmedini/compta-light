import { test } from '../fixtures/tenant';

/** QA helper: `SCREENSHOTS=1 pnpm test:e2e tests/screenshots.spec.ts` saves PR screenshots to e2e/screenshots. */
const dir = process.env.SCREENSHOT_DIR ?? 'screenshots';
test.skip(!process.env.SCREENSHOTS, 'screenshots only on demand');

for (const scheme of ['dark', 'light'] as const) {
  test(`sign-in screens (${scheme})`, async ({ browser }) => {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
      colorScheme: scheme,
    });
    await page.goto('/connexion');
    await page.getByRole('heading', { name: 'Connexion' }).waitFor();
    await page.screenshot({ path: `${dir}/login-${scheme}.png` });
    await page.goto('/inscription');
    await page.getByRole('button', { name: 'Créer l’espace' }).click();
    await page.screenshot({ path: `${dir}/signup-errors-${scheme}.png`, fullPage: true });
  });

  test(`dashboard (${scheme})`, async ({ page, tenant: _t }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.getByRole('heading', { name: /Bonjour|Tableau de bord/ }).waitFor();
    await page.screenshot({ path: `${dir}/dashboard-${scheme}.png` });
    await page.getByRole('button', { name: 'Mon compte' }).click();
    await page.screenshot({ path: `${dir}/user-menu-${scheme}.png` });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('link', { name: 'Plan comptable' }).click();
    await page.getByRole('table').waitFor();
    await page.screenshot({ path: `${dir}/chart-${scheme}.png` });
    await page.goto('/plan-comptable?compte=5321');
    await page.getByRole('button', { name: 'Ajouter un sous-compte (5321)' }).click();
    await page.screenshot({ path: `${dir}/chart-dialog-${scheme}.png` });
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Comptes de l’application' }).click();
    await page.screenshot({ path: `${dir}/chart-system-${scheme}.png` });
    await page.getByRole('link', { name: 'Exercices' }).click();
    await page.getByText('Aucun exercice ouvert').waitFor();
    await page.screenshot({ path: `${dir}/fiscal-empty-${scheme}.png` });
    await page
      .getByRole('button', { name: /Ouvrir l’exercice/ })
      .first()
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Ouvrir l’exercice/ })
      .click();
    await page.getByRole('heading', { name: /^Exercice / }).waitFor();
    await page.screenshot({ path: `${dir}/fiscal-${scheme}.png` });
    await page.getByRole('link', { name: 'Tableau de bord' }).click();
    await page.getByRole('link', { name: 'Voir le plan comptable' }).waitFor();
    await page.screenshot({ path: `${dir}/dashboard-step2-${scheme}.png` });
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').fill('banque');
    await page.getByRole('option').first().waitFor();
    await page.screenshot({ path: `${dir}/palette-${scheme}.png` });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 800 });
    await page.screenshot({ path: `${dir}/dashboard-mobile-${scheme}.png` });
  });
}

for (const scheme of ['dark', 'light'] as const) {
  test(`entries (${scheme})`, async ({ page, tenant: _t }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.request.post('/api/fiscal-years', { data: { year: new Date().getFullYear() } });
    await page.goto('/ecritures');
    await page.getByRole('heading', { name: 'Écritures' }).waitFor();
    await page.screenshot({ path: `${dir}/entries-empty-${scheme}.png` });
    await page.goto('/ecritures/nouvelle');
    await page
      .getByLabel('Libellé', { exact: true })
      .fill('Facture F-2026-118, Société Dar El Kitab');
    const line = async (n: number, code: string, side: 'Débit' | 'Crédit', amount: string) => {
      const account = page.getByRole('combobox', { name: `Compte, Ligne ${n}` });
      await account.fill(code);
      await account.press('Tab');
      const field = page.getByRole('textbox', { name: `${side}, Ligne ${n}` });
      await field.fill(amount);
      await field.press('Tab');
    };
    await line(1, '4111', 'Débit', '1 191');
    await line(2, '705', 'Crédit', '1 000');
    await page.getByRole('button', { name: 'Ajouter une ligne' }).click();
    await page.getByRole('combobox', { name: 'Compte, Ligne 3' }).fill('tva coll');
    await page.getByRole('listbox').waitFor();
    await page.screenshot({ path: `${dir}/entry-picker-${scheme}.png` });
    await page.getByRole('combobox', { name: 'Compte, Ligne 3' }).press('Enter');
    await page.getByRole('textbox', { name: 'Crédit, Ligne 3' }).fill('190');
    await page.getByRole('textbox', { name: 'Crédit, Ligne 3' }).press('Tab');
    await page.screenshot({ path: `${dir}/entry-unbalanced-${scheme}.png` });
    await page.getByRole('button', { name: 'Ajouter une ligne' }).click();
    await page.getByRole('combobox', { name: 'Compte, Ligne 4' }).fill('437');
    await page.getByRole('combobox', { name: 'Compte, Ligne 4' }).press('Tab');
    await page.getByText('Équilibrée').waitFor();
    await page.screenshot({ path: `${dir}/entry-balanced-${scheme}.png` });
    await page.getByRole('button', { name: 'Comptabiliser' }).click();
    await page.getByRole('button', { name: 'Extourner' }).waitFor();
    await page.screenshot({ path: `${dir}/entry-posted-${scheme}.png` });
    await page.getByRole('button', { name: 'Extourner' }).click();
    await page.screenshot({ path: `${dir}/entry-reverse-${scheme}.png` });
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Comptabiliser l’extourne' })
      .click();
    await page.getByRole('link', { name: /Extourne de/ }).waitFor();
    await page.getByRole('link', { name: 'Écritures', exact: true }).click();
    await page.getByRole('table').waitFor();
    await page.screenshot({ path: `${dir}/entries-list-${scheme}.png` });
  });
}

for (const scheme of ['dark', 'light'] as const) {
  test(`reports (${scheme})`, async ({ page, tenant: _t }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1280, height: 900 });
    const { seedLedger } = await import('../fixtures/ledger');
    await seedLedger(page.request);
    await page.goto('/etats/balance');
    await page.getByText('Débit et crédit égaux').waitFor();
    await page.screenshot({ path: `${dir}/report-balance-${scheme}.png`, fullPage: true });
    await page.getByRole('link', { name: 'Ouvrir le grand livre du compte 4111' }).click();
    await page.getByText(/^Solde au/).waitFor();
    await page.screenshot({ path: `${dir}/report-ledger-${scheme}.png` });
    await page.getByRole('link', { name: 'Journaux' }).click();
    await page.getByRole('button', { name: 'VT' }).click();
    await page.getByText('2 écritures').waitFor();
    await page.screenshot({ path: `${dir}/report-journal-${scheme}.png` });
  });
}

test('report PDFs', async ({ page, tenant: _t }) => {
  const { writeFile } = await import('node:fs/promises');
  const { seedLedger } = await import('../fixtures/ledger');
  const { year } = await seedLedger(page.request);
  const accounts: { id: string; code: string }[] = await (
    await page.request.get('/api/accounts')
  ).json();
  const journals: { id: string; code: string }[] = await (
    await page.request.get('/api/journals')
  ).json();
  const range = `from=${year}-01-01&to=${year}-12-31&format=pdf`;
  const save = async (url: string, name: string) =>
    writeFile(`${dir}/${name}.pdf`, await (await page.request.get(url)).body());
  await save(`/api/reports/trial-balance?${range}`, 'balance');
  await save(
    `/api/reports/general-ledger?accountId=${accounts.find((a) => a.code === '411')!.id}&${range}`,
    'grand-livre-411',
  );
  await save(
    `/api/reports/journal?journalId=${journals.find((j) => j.code === 'VT')!.id}&${range}`,
    'journal-VT',
  );
});

for (const scheme of ['light', 'dark'] as const) {
  test(`quick entry and partners (${scheme})`, async ({ page, tenant: _t }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1360, height: 900 });
    await page.request.post('/api/fiscal-years', { data: { year: new Date().getFullYear() } });
    for (const p of [
      {
        kind: 'supplier',
        name: 'Cabinet Ben Ali, expert-comptable',
        matriculeFiscal: '1234567RAM000',
        rsCode: 'RS_HON_3',
        address: 'Rue du Lac Léman, Tunis',
      },
      {
        kind: 'client',
        name: 'Société Dar El Kitab',
        matriculeFiscal: '7654321CAM000',
        address: 'Sfax',
      },
      { kind: 'both', name: 'Atelier Ben Salah', matriculeFiscal: null },
      { kind: 'supplier', name: 'STEG', matriculeFiscal: '0000123BAP000', rsCode: null },
    ]) {
      await page.request.post('/api/partners', { data: p });
    }
    await page.goto('/tiers');
    await page.getByText('4 tiers').waitFor();
    await page.screenshot({ path: `${dir}/partners-${scheme}.png` });

    await page.goto('/ecritures/facture?type=achat');
    await page.getByLabel('N° de facture').fill('NH-2026-031');
    await page.getByRole('combobox', { name: 'Fournisseur' }).fill('ben ali');
    await page.getByRole('combobox', { name: 'Fournisseur' }).press('Enter');
    await page
      .getByRole('textbox', { name: 'Désignation, Ligne 1' })
      .fill('Honoraires tenue comptable');
    await page.getByRole('textbox', { name: 'Montant HT, Ligne 1' }).fill('1 500');
    await page.getByRole('textbox', { name: 'Montant HT, Ligne 1' }).press('Tab');
    await page.getByRole('button', { name: 'Ajouter une ligne' }).click();
    await page.getByRole('textbox', { name: 'Désignation, Ligne 2' }).fill('Débours');
    await page.getByRole('textbox', { name: 'Montant HT, Ligne 2' }).fill('35');
    await page.getByRole('combobox', { name: 'TVA, Ligne 2' }).selectOption('TVA0');
    await page.getByText('Net à payer').waitFor();
    await page.screenshot({ path: `${dir}/quick-purchase-${scheme}.png`, fullPage: true });
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`teif import (${scheme})`, async ({ page, tenant: _t }) => {
    const { fileURLToPath } = await import('node:url');
    const fx = (n: string) =>
      fileURLToPath(new URL(`../../packages/domain/test/fixtures/teif/${n}`, import.meta.url));
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1360, height: 1000 });
    await page.request.post('/api/fiscal-years', { data: { year: 2027 } });
    await page.request.post('/api/partners', {
      data: { kind: 'supplier', name: 'Garage Auto Lac', matriculeFiscal: '1234567RAM000' },
    });
    await page.goto('/ecritures/import');
    await page
      .locator('input[type=file]')
      .setInputFiles([fx('v188-multirate.xml'), fx('v188-simple.xml')]);
    await page.getByRole('article', { name: /ÉQUIPEMENTS DU SAHEL SA/ }).waitFor();
    await page.getByRole('article', { name: /Garage Auto Lac/ }).waitFor();
    await page.screenshot({ path: `${dir}/import-preview-${scheme}.png` });
    const sahel = page.getByRole('article', { name: /ÉQUIPEMENTS/ });
    await sahel.getByRole('button', { name: 'Voir l’écriture générée' }).click();
    await sahel.getByRole('table').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${dir}/import-preview-entry-${scheme}.png` });
    await page
      .getByRole('article', { name: /Garage Auto Lac/ })
      .getByRole('button', { name: 'Enregistrer en brouillon' })
      .click();
    await page.getByText('Brouillon créé', { exact: true }).first().waitFor();
    await page.mouse.wheel(0, -5000);
    await page.screenshot({ path: `${dir}/import-after-${scheme}.png` });
    await page.getByRole('link', { name: 'Ouvrir l’écriture' }).click();
    await page.getByRole('button', { name: 'Comptabiliser' }).waitFor();
    await page
      .getByLabel('Journal')
      .locator('option:checked', { hasText: 'AC' })
      .waitFor({ state: 'attached' });
    await page.screenshot({ path: `${dir}/import-draft-${scheme}.png` });
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`bank (${scheme})`, async ({ page, tenant: _t }) => {
    const { fileURLToPath } = await import('node:url');
    const fx = (n: string) => fileURLToPath(new URL(`../fixtures/${n}`, import.meta.url));
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1360, height: 1000 });
    await page.goto('/banque');
    await page.locator('input[type=file]').setInputFiles(fx('biat-tnd-synthetique.pdf'));
    const tnd = page.getByRole('article', { name: 'biat-tnd-synthetique.pdf' });
    await tnd.getByRole('combobox', { name: 'Compte comptable' }).fill('5321');
    await tnd.getByRole('combobox', { name: 'Compte comptable' }).press('Tab');
    await tnd.getByRole('button', { name: /Importer/ }).click();
    await page.getByText(/opérations importées/).waitFor();
    await page.locator('input[type=file]').setInputFiles(fx('biat-usd-synthetique.pdf'));
    await page.getByRole('article', { name: 'biat-usd-synthetique.pdf' }).waitFor();
    await page.screenshot({ path: `${dir}/bank-preview-${scheme}.png` });
    const usd = page.getByRole('article', { name: 'biat-usd-synthetique.pdf' });
    await usd.getByRole('button', { name: /Créer un sous-compte/ }).click();
    await page.getByRole('dialog').waitFor();
    await page.screenshot({ path: `${dir}/bank-new-ledger-${scheme}.png` });
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Créer|Ajouter/ })
      .click();
    await usd.getByRole('button', { name: /Importer/ }).click();
    await page.getByRole('listitem').filter({ hasText: 'BIAT USD' }).waitFor();
    await page.screenshot({ path: `${dir}/bank-accounts-${scheme}.png` });
    await page.getByRole('listitem').filter({ hasText: 'BIAT USD' }).click();
    await page.getByRole('heading', { name: /Opérations : BIAT USD/ }).waitFor();
    await page.getByRole('cell', { name: /ACHAT NEGOCIE/ }).waitFor();
    await page.screenshot({ path: `${dir}/bank-usd-lines-${scheme}.png` });
  });
}
