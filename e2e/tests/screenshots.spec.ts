import { test } from '../fixtures/tenant';

/** QA helper: `SCREENSHOTS=1 pnpm test:e2e tests/screenshots.spec.ts` saves PR screenshots to e2e/screenshots. */
const dir = process.env.SCREENSHOT_DIR ?? 'screenshots';
test.skip(!process.env.SCREENSHOTS, 'screenshots only on demand');
test('screens', async ({ browser }) => {
  const anon = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await anon.goto('/connexion');
  await anon.getByRole('heading', { name: 'Connexion' }).waitFor();
  await anon.screenshot({ path: `${dir}/login.png` });
  await anon.goto('/inscription');
  await anon.getByRole('button', { name: 'Créer l’espace' }).click();
  await anon.screenshot({ path: `${dir}/signup-errors.png`, fullPage: true });
});
test('dashboard', async ({ page, tenant: _t }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page.getByRole('heading', { name: 'Tableau de bord' }).waitFor();
  await page.screenshot({ path: `${dir}/dashboard.png` });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.screenshot({ path: `${dir}/dashboard-mobile.png` });
});
