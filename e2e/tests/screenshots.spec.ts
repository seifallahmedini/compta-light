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
