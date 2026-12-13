import { test } from '../fixtures/tenant';
import type { Page } from '@playwright/test';
import { seedDeclaration } from '../fixtures/declaration';
import { seedLedger } from '../fixtures/ledger';
import { fileURLToPath } from 'node:url';
import { signUpExempleSarl } from '../fixtures/exemple';
import { busyCompany, monthToDeclare } from '../fixtures/busy';
import { collaborator, comptableWithFirm } from '../fixtures/firm';
import { asOwner, seedOwnerYear, uploadDocument } from '../fixtures/owner';
import { company, month, proof } from '../fixtures/month';

const teif = (name: string) =>
  fileURLToPath(new URL(`../fixtures/month-end/${name}`, import.meta.url));

/** QA helper: `SCREENSHOTS=1 pnpm test:e2e tests/screenshots.spec.ts` saves PR screenshots to e2e/screenshots. */
const dir = process.env.SCREENSHOT_DIR ?? 'screenshots';
test.skip(!process.env.SCREENSHOTS, 'screenshots only on demand');

for (const scheme of ['dark', 'light'] as const) {
  test(`owner space (${scheme})`, async ({ page, tenant: _t }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1440, height: 940 });
    await seedOwnerYear(page);
    await uploadDocument(page, 'ticket-cafe.jpg', 'image/jpeg');
    await page.request.post('/api/documents', {
      multipart: {
        file: {
          name: 'facture-garage.xml',
          mimeType: 'text/xml',
          buffer: (await import('node:fs')).readFileSync(teif('facture-garage-2027-01.xml')),
        },
      },
    });
    await uploadDocument(page, 'facture-papeterie.pdf', 'application/pdf');
    await asOwner(page, '/gerant/documents');
    await page.getByRole('region', { name: 'Ce document' }).waitFor();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${dir}/owner-documents-${scheme}.png` });
    await page
      .getByRole('region', { name: 'À valider' })
      .screenshot({ path: `${dir}/owner-card-${scheme}.png` });
    await page.getByRole('button', { name: 'Activer…' }).click();
    await page.getByRole('dialog').waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/owner-ai-consent-${scheme}.png` });
    await page.getByRole('button', { name: 'Pas maintenant' }).click();
    await page.getByRole('button', { name: /facture-garage\.xml/ }).click();
    await page.getByText(/Nouveau fournisseur/).waitFor();
    await page.screenshot({ path: `${dir}/owner-documents-teif-${scheme}.png` });
    await page.getByRole('button', { name: /ticket-cafe\.jpg/ }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/owner-documents-photo-${scheme}.png` });
    await page.getByRole('tab', { name: /Justificatifs manquants/ }).click();
    await page.getByText('Ajouter le justificatif').first().waitFor();
    await page.screenshot({ path: `${dir}/owner-missing-${scheme}.png` });
    await page.goto('/gerant/impots');
    await page.getByRole('region', { name: 'À mettre de côté' }).waitFor();
    await page.screenshot({ path: `${dir}/owner-taxes-${scheme}.png`, fullPage: true });
    await page.goto('/gerant/comptable');
    await page.getByRole('heading', { name: 'Dossier de l’année' }).waitFor();
    await page.screenshot({ path: `${dir}/owner-accountant-${scheme}.png` });
    await page.goto('/');
    await page.getByRole('heading', { name: 'Mon espace' }).waitFor();
    await page.getByText(/ DT$/).first().waitFor();
    await page.screenshot({ path: `${dir}/owner-home-${scheme}.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.getByRole('heading', { name: 'Mon espace' }).waitFor();
    await page.getByText(/ DT$/).first().waitFor();
    await page.screenshot({ path: `${dir}/owner-home-mobile-${scheme}.png`, fullPage: true });
    await page.goto('/gerant/impots');
    await page.getByRole('region', { name: 'À mettre de côté' }).waitFor();
    await page.screenshot({ path: `${dir}/owner-taxes-mobile-${scheme}.png`, fullPage: true });
    await page.goto('/gerant/documents');
    await page.getByRole('region', { name: 'Ce document' }).waitFor();
    await page.screenshot({ path: `${dir}/owner-documents-mobile-${scheme}.png`, fullPage: true });
  });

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
    await page.getByRole('heading', { name: /Tableau de bord/ }).waitFor();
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

for (const scheme of ['light', 'dark'] as const) {
  test(`bank matching (${scheme})`, async ({ page, tenant: _t }) => {
    const { fileURLToPath } = await import('node:url');
    const fx = (n: string) => fileURLToPath(new URL(`../fixtures/${n}`, import.meta.url));
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.request.post('/api/fiscal-years', { data: { year: 2027 } });
    const accounts: { id: string; code: string }[] = await (
      await page.request.get('/api/accounts')
    ).json();
    for (const [name, ht, tax] of [
      ['Atelier Ben Salah', '970', 'TVA19'],
      ['Acme Inc', '15000', 'EXO'],
    ] as const) {
      const p = await (
        await page.request.post('/api/partners', { data: { kind: 'client', name } })
      ).json();
      const d = await (
        await page.request.post('/api/entries/quick', {
          data: {
            kind: 'sale',
            date: '2027-03-01',
            reference: `F-${name.slice(0, 4).toUpperCase()}`,
            partnerId: p.id,
            lines: [{ accountId: accounts.find((a) => a.code === '705')!.id, ht, taxCode: tax }],
          },
        })
      ).json();
      await page.request.post(`/api/entries/${d.id}/post`);
    }
    await page.goto('/banque');
    for (const [file, ledger] of [
      ['biat-tnd-synthetique.pdf', '5321'],
      ['biat-usd-synthetique.pdf', '5324'],
    ] as const) {
      await page.locator('input[type=file]').setInputFiles(fx(file));
      const card = page.getByRole('article', { name: file });
      await card.getByRole('combobox', { name: 'Compte comptable' }).fill(ledger);
      await card.getByRole('combobox', { name: 'Compte comptable' }).press('Tab');
      await card.getByRole('button', { name: /Importer/ }).click();
      await card.waitFor({ state: 'hidden' });
    }
    // Dinar account: the customer payment.
    await page.getByRole('listitem').filter({ hasText: 'BIAT TND' }).click();
    await page
      .getByRole('row', { name: /ATELIER BEN SALAH/ })
      .getByRole('button', { name: 'Rapprocher' })
      .click();
    const panel = page.getByRole('complementary', { name: 'Rapprocher l’opération' });
    await panel.getByText('Même montant').first().waitFor();
    await clearToasts(page);
    await page.screenshot({ path: `${dir}/match-invoice-${scheme}.png` });
    await panel.getByRole('button', { name: 'Rapprocher et comptabiliser' }).click();
    await page
      .getByText(/Opération rapprochée/)
      .first()
      .waitFor();
    // Bank fees with VAT.
    await page
      .getByRole('row', { name: /COMMISSION/ })
      .getByRole('button', { name: 'Rapprocher' })
      .click();
    await panel.getByRole('button', { name: 'Passer l’écriture' }).waitFor();
    await clearToasts(page);
    await page.screenshot({ path: `${dir}/match-fees-${scheme}.png` });
    // USD account: a foreign receipt at a rate.
    await page.getByRole('listitem').filter({ hasText: 'BIAT USD' }).click();
    await page
      .getByRole('row', { name: /VIREMENT ETRANGER/ })
      .getByRole('button', { name: 'Rapprocher' })
      .click();
    await panel.getByLabel('Cours : dinars pour 1 USD').fill('3.1');
    await panel
      .getByRole('checkbox', { name: /Acme Inc/ })
      .first()
      .check();
    await panel.getByText(/Gain de change/).waitFor();
    await clearToasts(page);
    await page.screenshot({ path: `${dir}/match-usd-${scheme}.png` });
    await panel.screenshot({ path: `${dir}/match-usd-panel-${scheme}.png` });
    await panel.getByRole('button', { name: 'Rapprocher et comptabiliser' }).click();
    await page
      .getByText(/Opération rapprochée/)
      .first()
      .waitFor();
    await page.getByRole('button', { name: 'Toutes' }).click();
    await clearToasts(page);
    await page.screenshot({ path: `${dir}/match-done-${scheme}.png` });
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`declaration (${scheme})`, async ({ page, tenant: _t }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1440, height: 1000 });
    const { draft } = await seedDeclaration(page.request);
    // Last month's credit, carried into March.
    await page.goto('/declaration?mois=2027-03');
    const panel = page.getByRole('region', { name: 'Prêt à déclarer' });
    await panel.waitFor();
    await page.screenshot({ path: `${dir}/declaration-open-${scheme}.png` });

    await page.getByRole('button', { name: 'Clôturer mars' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Clôturer le mois' }).click();
    await page.getByRole('dialog').getByRole('alert').waitFor();
    await page.screenshot({ path: `${dir}/declaration-lock-drafts-${scheme}.png` });
    await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();

    await page.request.delete(`/api/entries/${draft}`);
    await page.reload();
    await page.getByRole('button', { name: 'Clôturer mars' }).click();
    await page.screenshot({ path: `${dir}/declaration-lock-confirm-${scheme}.png` });
    await page.getByRole('dialog').getByRole('button', { name: 'Clôturer le mois' }).click();
    await page.getByRole('button', { name: 'Rouvrir le mois' }).waitFor();
    await clearToasts(page);
    await page.screenshot({ path: `${dir}/declaration-locked-${scheme}.png` });

    // April starts with March's credit and has TVA to pay.
    const accounts: { id: string; code: string }[] = await (
      await page.request.get('/api/accounts')
    ).json();
    const d = await (
      await page.request.post('/api/entries/quick', {
        data: {
          kind: 'sale',
          date: '2027-04-08',
          reference: 'F-010',
          lines: [
            { accountId: accounts.find((a) => a.code === '705')!.id, ht: '3000', taxCode: 'TVA19' },
          ],
          stamp: '1',
        },
      })
    ).json();
    await page.request.post(`/api/entries/${d.id}/post`);
    await page.getByRole('button', { name: 'Mois suivant' }).click();
    await page.getByText('Crédit reporté de mars 2027').waitFor();
    await page.screenshot({ path: `${dir}/declaration-april-${scheme}.png` });

    await page.getByRole('button', { name: 'Mois précédent' }).click();
    await page.getByRole('button', { name: 'Rouvrir le mois' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Rouvrir le mois' }).click();
    await page.getByText('Indiquez pourquoi le mois est rouvert.').waitFor();
    await page.screenshot({ path: `${dir}/declaration-unlock-${scheme}.png` });

    if (scheme === 'light') {
      const pdf = await page.request.get('/api/tax/summary?month=2027-03&format=pdf');
      const fs = await import('node:fs/promises');
      await fs.writeFile(`${dir}/declaration-2027-03.pdf`, await pdf.body());
    }
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`members (${scheme})`, async ({ page, browser, tenant: _t }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedLedger(page.request);
    // A pending invitation, to show the list.
    await page.request.post('/api/invitations', {
      data: { email: 'stagiaire@cabinet.tn', role: 'accountant' },
    });

    await page.goto('/membres');
    const invite = page.getByRole('region', { name: 'Inviter votre expert-comptable' });
    await invite.waitFor();
    await page.screenshot({ path: `${dir}/members-${scheme}.png` });

    const email = `leila.${scheme}.${Date.now()}@cabinet.tn`;
    await invite.getByLabel('Adresse e-mail').fill(email);
    await invite.getByRole('button', { name: 'Créer le lien' }).click();
    const ready = page.getByRole('region', { name: `Lien pour ${email}` });
    const link = await ready.getByRole('textbox').inputValue();
    await page.screenshot({ path: `${dir}/members-link-${scheme}.png` });

    // The accountant already has an account for their own firm: they join with it.
    const ctx = await browser.newContext({
      colorScheme: scheme,
      viewport: { width: 1280, height: 800 },
    });
    const acc = await ctx.newPage();
    await acc.request.post('/api/auth/signup', {
      data: {
        companyName: 'Cabinet Ben Amor',
        matriculeFiscal: '7654321B/A/P/000',
        fullName: 'Leïla Ben Amor',
        email,
        password: 'un-mot-de-passe-solide',
      },
    });
    await acc.request.post('/api/auth/logout');
    await acc.goto(link);
    await acc.getByRole('heading', { name: /^Rejoindre / }).waitFor();
    await acc.screenshot({ path: `${dir}/invitation-${scheme}.png` });
    await acc.getByLabel('Votre mot de passe Compta-light').fill('un-mot-de-passe-solide');
    await acc.getByRole('button', { name: /^Rejoindre / }).click();
    await acc.getByRole('heading', { name: /Tableau de bord/ }).waitFor();
    await acc.getByRole('button', { name: 'Mon compte' }).click();
    await acc.screenshot({ path: `${dir}/company-switch-${scheme}.png` });
    await acc.keyboard.press('Escape');
    await acc.goto('/membres');
    await acc.getByRole('table').waitFor();
    await acc.screenshot({ path: `${dir}/members-accountant-${scheme}.png` });
    await ctx.close();
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`history (${scheme})`, async ({ page, tenant: _t }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1280, height: 1000 });
    const { draft } = await seedDeclaration(page.request);
    await page.request.delete(`/api/entries/${draft}`);
    const years: { periods: { id: string; month: number }[] }[] = await (
      await page.request.get('/api/fiscal-years')
    ).json();
    const march = years[0]!.periods.find((p) => p.month === 3)!;
    await page.request.post(`/api/periods/${march.id}/lock`);
    await page.request.post('/api/invitations', {
      data: { email: 'leila@cabinet.tn', role: 'accountant' },
    });
    await page.request.post(`/api/periods/${march.id}/unlock`, {
      data: { reason: 'Facture Informatique Plus reçue après la déclaration' },
    });
    await page.goto('/historique');
    await page.getByText(/a rouvert/).waitFor();
    await page.screenshot({ path: `${dir}/history-${scheme}.png` });
    await page.getByRole('button', { name: 'Clôtures' }).click();
    await page.getByText(/a clôturé/).waitFor();
    await page.screenshot({ path: `${dir}/history-periods-${scheme}.png` });
  });
}

async function clearToasts(page: Page) {
  const close = page.locator('.toast').getByRole('button', { name: 'Fermer' });
  while ((await close.count()) > 0) await close.first().click();
}

for (const scheme of ['light', 'dark'] as const) {
  test(`invoice preview (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1360, height: 900 });
    await signUpExempleSarl(page);
    await page.request.post('/api/partners', {
      data: {
        kind: 'client',
        name: 'Société Dar El Kitab',
        matriculeFiscal: null,
        address: 'Avenue Habib Bourguiba, Tunis',
      },
    });

    // Quick entry: a sale on two rates with the invoice beside it (the client has no MF yet).
    await page.goto('/ecritures/facture');
    await page.getByLabel('Date de la facture').fill('2027-01-20');
    await page.getByRole('radio', { name: 'Facture' }).check({ force: true });
    await page.getByLabel('N° de facture').fill('FV-2027-012');
    await page.getByRole('combobox', { name: 'Client' }).fill('dar el');
    await page.getByRole('combobox', { name: 'Client' }).press('Enter');
    await page
      .getByRole('textbox', { name: 'Désignation, Ligne 1' })
      .fill('Formation Excel avancé');
    await page.getByRole('textbox', { name: 'Montant HT, Ligne 1' }).fill('1 200');
    await page.getByRole('textbox', { name: 'Montant HT, Ligne 1' }).press('Tab');
    await page.getByRole('button', { name: 'Ajouter une ligne' }).click();
    await page
      .getByRole('textbox', { name: 'Désignation, Ligne 2' })
      .fill('Support de cours imprimé');
    await page.getByRole('textbox', { name: 'Montant HT, Ligne 2' }).fill('80');
    await page.getByRole('combobox', { name: 'TVA, Ligne 2' }).selectOption('TVA7');
    await page.getByRole('textbox', { name: 'Montant HT, Ligne 2' }).press('Tab');
    await page.getByRole('list', { name: 'Mentions manquantes' }).waitFor();
    await page.screenshot({ path: `${dir}/quick-invoice-${scheme}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Agrandir la facture' }).click();
    await page.screenshot({ path: `${dir}/quick-invoice-dialog-${scheme}.png` });
    await page.keyboard.press('Escape');
    if (scheme === 'light') {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `${dir}/quick-invoice-mobile.png`, fullPage: true });
      await page.setViewportSize({ width: 1360, height: 900 });
    }
    await page.getByRole('button', { name: 'Comptabiliser' }).click();
    await page.getByRole('heading', { name: /^VT-2027-000\d$/ }).waitFor();

    // El Fatoora: the garage's invoice before booking it, then from its entry.
    await page.goto('/ecritures/import');
    await page.locator('input[type=file]').setInputFiles(teif('facture-garage-2027-01.xml'));
    const card = page.getByRole('article', { name: 'GARAGE AUTO LAC SARL, FA-2026-0417' });
    await card.getByRole('button', { name: 'Voir la facture' }).click();
    await page.getByRole('dialog').getByRole('article').waitFor();
    await page.screenshot({ path: `${dir}/teif-invoice-${scheme}.png` });
    await page.keyboard.press('Escape');
    await card.getByRole('button', { name: 'Comptabiliser' }).click();
    await card.getByRole('link', { name: 'Ouvrir l’écriture' }).click();
    await page.getByRole('heading', { name: /^AC-2027-000\d$/ }).waitFor();
    await page.screenshot({ path: `${dir}/entry-source-${scheme}.png` });
    await page.getByRole('button', { name: 'Voir la facture' }).click();
    await page.getByRole('dialog').getByRole('article').waitFor();
    await page.screenshot({ path: `${dir}/entry-invoice-${scheme}.png` });

    // A quick entry edited by hand: the reduced invoice read from its lines.
    const draft = await (
      await page.request.post('/api/entries/quick', {
        data: {
          kind: 'sale',
          date: '2027-01-25',
          reference: 'FV-2027-013',
          partnerName: 'Client comptoir',
          lines: [
            { accountId: await account(page, '705'), ht: '500', taxCode: 'TVA19', label: 'Audit' },
          ],
          stamp: '1',
        },
      })
    ).json();
    await page.request.put(`/api/entries/${draft.id}`, {
      data: {
        journalId: draft.journal.id,
        date: draft.date,
        label: `${draft.label} (corrigée)`,
        lines: draft.lines.map((l: Record<string, unknown>) => ({
          accountId: l.accountId,
          debit: l.debit,
          credit: l.credit,
          label: l.label,
          partnerId: l.partnerId,
          taxCode: l.taxCode,
          taxBase: l.taxBase,
        })),
      },
    });
    await page.goto(`/ecritures/${draft.id}`);
    await page.getByRole('button', { name: 'Voir la facture' }).click();
    await page.getByRole('dialog').getByRole('article').waitFor();
    await page.screenshot({ path: `${dir}/entry-invoice-reduced-${scheme}.png` });
  });
}

async function account(page: Page, code: string) {
  const all: { id: string; code: string }[] = await (
    await page.request.get('/api/accounts')
  ).json();
  return all.find((a) => a.code === code)!.id;
}

for (const scheme of ['light', 'dark'] as const) {
  test(`dashboard to-do (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1360, height: 900 });
    await busyCompany(page);
    await page.goto('/');
    await page.getByRole('list', { name: 'À traiter' }).waitFor();
    await page.screenshot({ path: `${dir}/dashboard-busy-${scheme}.png`, fullPage: true });
    if (scheme === 'light') {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `${dir}/dashboard-mobile.png`, fullPage: true });
    }
  });

  test(`dashboard all clear (${scheme})`, async ({ page, tenant: _t }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1360, height: 900 });
    await page.request.post('/api/fiscal-years', { data: { year: new Date().getFullYear() } });
    await page.goto('/');
    await page.getByText('Rien à traiter').waitFor();
    await page.screenshot({ path: `${dir}/dashboard-clear-${scheme}.png`, fullPage: true });
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`firm portfolio (${scheme})`, async ({ page, browser, tenant: _t }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1360, height: 900 });
    await comptableWithFirm(page);
    const month = monthToDeclare();
    const year = Number(month.slice(0, 4));
    const client = async (name: string, mf: string) => {
      const res = await page.request.post('/api/firm/clients', {
        data: { name, matriculeFiscal: mf, fiscalYear: year },
      });
      return (await res.json()).tenantId as string;
    };
    /** Runs `fn` inside a client company, then comes back to the firm. */
    const inside = async (tenantId: string, fn: () => Promise<void>) => {
      await page.request.post('/api/auth/switch', { data: { tenantId } });
      await fn();
    };
    const accounts = async () =>
      (await (await page.request.get('/api/accounts')).json()) as { id: string; code: string }[];
    const sale = async (date: string, ht: string, post: boolean) => {
      const acc = await accounts();
      const e = await (
        await page.request.post('/api/entries/quick', {
          data: {
            kind: 'sale',
            date,
            reference: `FV-${Math.random().toString(16).slice(2, 6)}`,
            partnerName: 'Client comptoir',
            lines: [{ accountId: acc.find((a) => a.code === '705')!.id, ht, taxCode: 'TVA19' }],
            stamp: '1',
          },
        })
      ).json();
      if (post) await page.request.post(`/api/entries/${e.id}/post`);
    };

    const atelier = await client('Atelier Zitouna', '4567891/D/A/M/000');
    await inside(atelier, async () => {
      await sale(`${month}-08`, '3200', true);
      await sale(`${month}-21`, '850', false);
    });
    const boulangerie = await client('Boulangerie El Manar', '2345678/B/A/M/000');
    await inside(boulangerie, async () => {
      await sale(`${month}-12`, '12400', true);
    });
    const dentiste = await client('Cabinet dentaire Lac 2', '3456789/C/P/M/000');
    await inside(dentiste, async () => {
      await sale(`${month}-05`, '6000', true);
      const years = await (await page.request.get('/api/fiscal-years')).json();
      const period = years[0].periods.find((p: { startDate: string }) =>
        p.startDate.startsWith(month),
      );
      await page.request.post(`/api/periods/${period.id}/lock`);
    });
    await client('Dar El Kitab', '5678912/E/A/M/000');
    const sami = await collaborator(page, browser);
    await page.request.put(`/api/firm/clients/${atelier}/assignees`, {
      data: { userIds: [(await (await sami.page.request.get('/api/auth/me')).json()).user.id] },
    });
    await sami.context.close();

    await page.goto('/cabinet');
    await page.getByRole('table', { name: 'Dossiers clients' }).waitFor();
    await page.screenshot({ path: `${dir}/firm-portfolio-${scheme}.png`, fullPage: true });
    if (scheme === 'light') {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `${dir}/firm-portfolio-mobile.png`, fullPage: true });
      await page.setViewportSize({ width: 1360, height: 900 });
      await page.getByRole('button', { name: 'Nouveau dossier client' }).first().click();
      await page.getByLabel('Raison sociale').fill('Société Nour');
      await page.getByLabel('Matricule fiscal').fill('6789123/F/A/M/000');
      await page.screenshot({ path: `${dir}/firm-new-client.png` });
      await page.keyboard.press('Escape');
    }
    await page.goto('/cabinet/equipe');
    await page.getByRole('table', { name: 'Accès aux dossiers' }).waitFor();
    await page.screenshot({ path: `${dir}/firm-team-${scheme}.png`, fullPage: true });

    await page.goto('/cabinet');
    await page.getByRole('button', { name: 'Ouvrir le dossier Dar El Kitab' }).click();
    await page.getByRole('region', { name: 'Dossier en cours' }).waitFor();
    await page.screenshot({ path: `${dir}/firm-banner-${scheme}.png` });
    await page.goto('/ouverture');
    await page.getByRole('combobox', { name: 'Compte, ligne 1' }).fill('5321');
    await page.getByRole('combobox', { name: 'Compte, ligne 1' }).press('Enter');
    await page.getByRole('textbox', { name: 'Débit, ligne 1' }).fill('18 450,250');
    await page.getByRole('combobox', { name: 'Compte, ligne 2' }).fill('5411');
    await page.getByRole('combobox', { name: 'Compte, ligne 2' }).press('Enter');
    await page.getByRole('textbox', { name: 'Débit, ligne 2' }).fill('640');
    await page.getByRole('button', { name: 'Ajouter un compte' }).click();
    await page.getByRole('combobox', { name: 'Compte, ligne 3' }).fill('1011');
    await page.getByRole('combobox', { name: 'Compte, ligne 3' }).press('Enter');
    await page.getByRole('textbox', { name: 'Crédit, ligne 3' }).fill('15000');
    await page.getByRole('textbox', { name: 'Crédit, ligne 3' }).press('Tab');
    await page.screenshot({ path: `${dir}/opening-balances-${scheme}.png`, fullPage: true });
  });
}

for (const scheme of ['dark', 'light'] as const) {
  test(`monthly close (${scheme})`, async ({ page, tenant: _t }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1280, height: 900 });
    await company(page, { rsSale: 'match', ai: true });
    await asOwner(page, '/gerant/mois');
    await page.getByRole('heading', { level: 1, name: 'Mois' }).waitFor();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/month-list-${scheme}.png` });

    await page.goto(`/gerant/mois/${month}`);
    await page.getByRole('region', { name: 'À compléter' }).waitFor();
    await page.screenshot({ path: `${dir}/month-in-progress-${scheme}.png`, fullPage: true });

    await page.getByLabel('Ajouter un certificat').setInputFiles(proof('certificat-lac.pdf'));
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/month-certificate-${scheme}.png` });
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Certificat enregistré').waitFor();
    await page.getByLabel('Ajouter le relevé').setInputFiles(proof('releve-mars.pdf'));
    await page.getByRole('region', { name: 'À compléter' }).waitFor({ state: 'detached' });
    await page.screenshot({ path: `${dir}/month-ready-${scheme}.png`, fullPage: true });

    await page.getByRole('button', { name: 'Clôturer le mois' }).click();
    await page.getByRole('dialog').waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/month-close-dialog-${scheme}.png` });
    await page.getByRole('dialog').getByRole('button', { name: 'Clôturer le mois' }).click();
    await page.locator('.month-closed').waitFor();
    await page.screenshot({ path: `${dir}/month-closed-${scheme}.png`, fullPage: true });
  });
}
