import { busyCompany } from '../fixtures/busy';
import { expect, test } from '../fixtures/tenant';

const pad = (n: number) => String(n).padStart(2, '0');
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
/** "4761.000" → the dashboard's "4 761,000" (any thousands space). */
const shown = (v: string) =>
  new RegExp(v.replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '[\\s\\u00a0\\u202f]'));

test('E-381 the dashboard lists what is left and each item opens its screen', async ({ page }) => {
  await busyCompany(page);
  await page.goto('/');
  const todo = page.getByRole('list', { name: 'À traiter' });
  await expect(
    todo.getByRole('link', { name: /1 facture El Fatoora à comptabiliser/ }),
  ).toBeVisible();
  await expect(
    todo.getByRole('link', { name: /3 opérations bancaires à rapprocher/ }),
  ).toBeVisible();
  await expect(todo.getByRole('link', { name: /2 brouillons à comptabiliser/ })).toBeVisible();
  await expect(todo.getByRole('link', { name: /La déclaration de .+ est bloquée/ })).toBeVisible();

  await todo.getByRole('link', { name: /opérations bancaires/ }).click();
  await expect(page).toHaveURL(/\/banque\?compte=/);
  await expect(page.getByRole('table')).toContainText('PRLV STEG FACTURE 0322');

  await page.goto('/');
  await todo.getByRole('link', { name: /El Fatoora/ }).click();
  await expect(page).toHaveURL(/\/ecritures\/import$/);

  await page.goto('/');
  await todo.getByRole('link', { name: /brouillons à comptabiliser/ }).click();
  await expect(page).toHaveURL(/\/ecritures\?statut=brouillon$/);
  await page
    .getByRole('row', { name: /FV-014/ })
    .getByRole('link')
    .click();
  await page.getByRole('button', { name: 'Comptabiliser' }).click();
  await expect(page.getByRole('heading', { name: /^VT-\d{4}-\d{4}$/ })).toBeVisible();

  await page.goto('/');
  await expect(todo.getByRole('link', { name: /1 brouillon à comptabiliser/ })).toBeVisible();
});

test('E-382 the figures agree with the trial balance', async ({ page }) => {
  const { month } = await busyCompany(page, { blocked: false });
  await page.goto('/');
  const figures = page.getByRole('region', { name: 'Chiffres clés' });
  await expect(figures.getByRole('link', { name: /^Clients/ })).toContainText(shown('4761.000'));
  await expect(figures.getByRole('link', { name: /^Banque/ })).toContainText(shown('12000.000'));

  const tb = await (
    await page.request.get(
      `/api/reports/trial-balance?from=${month.slice(0, 4)}-01-01&to=${todayIso()}`,
    )
  ).json();
  const rows = tb.classes.flatMap(
    (c: { rows: { code: string; closingDebit: string | null }[] }) => c.rows,
  );
  expect(rows.find((r: { code: string }) => r.code === '4111').closingDebit).toBe('4761.000');
  expect(rows.find((r: { code: string }) => r.code === '5321').closingDebit).toBe('12000.000');
});
