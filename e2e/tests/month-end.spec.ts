import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/tenant';

const fixture = (name: string) =>
  fileURLToPath(new URL(`../fixtures/month-end/${name}`, import.meta.url));
const expected = JSON.parse(readFileSync(fixture('expected.json'), 'utf8'));
/** "31787.200" → "31 787,200", as the screens print amounts (narrow no-break space). */
const shown = (v: string) =>
  new RegExp(
    v
      .replace('-', '')
      .replace('.', ',')
      .replace(/\B(?=(\d{3})+(?!\d))/g, '[\\s\\u00a0\\u202f]'),
  );

async function quickSale(
  page: Page,
  sale: { date: string; ref: string; client: string; mf: string; ht: string; tax: string },
) {
  await page.goto('/ecritures/facture');
  await page.getByLabel('Date de la facture').fill(sale.date);
  await page.getByLabel('N° de facture').fill(sale.ref);
  await page.getByRole('combobox', { name: 'Client' }).fill(sale.client);
  await page.getByRole('option', { name: `Créer « ${sale.client} »` }).click();
  await page
    .getByRole('dialog')
    .getByLabel(/Matricule fiscal/)
    .fill(sale.mf);
  await page.getByRole('dialog').getByRole('button', { name: 'Ajouter le tiers' }).click();
  await page.getByRole('textbox', { name: 'Montant HT, Ligne 1' }).fill(sale.ht);
  await page.getByRole('combobox', { name: 'TVA, Ligne 1' }).selectOption(sale.tax);
  await page.getByRole('button', { name: 'Comptabiliser' }).click();
  await expect(page.getByRole('heading', { name: /^VT-2027-000\d$/ })).toBeVisible();
}

test('E-032-01 a full month-end on the golden dataset gives the expected TVA figures', async ({
  page,
}) => {
  test.setTimeout(120_000);

  // 1. Sign up the company the dataset is addressed to, and open 2027.
  await page.goto('/inscription');
  await page.getByLabel('Raison sociale').fill('Société Exemple SARL');
  await page.getByLabel('Matricule fiscal').fill('7654321C/A/M/000');
  await page.getByLabel('Votre nom').fill('Seif Allah');
  await page.getByLabel('Adresse e-mail').fill(`gerant-${randomUUID().slice(0, 8)}@exemple.tn`);
  await page.getByLabel('Mot de passe', { exact: true }).fill('correct-horse-battery');
  await page.getByRole('button', { name: 'Créer l’espace' }).click();
  await expect(page.getByRole('heading', { name: /Tableau de bord/ })).toBeVisible();

  await page.getByRole('link', { name: 'Exercices' }).click();
  await page
    .getByRole('button', { name: /Ouvrir l’exercice/ })
    .first()
    .click();
  await page.getByRole('dialog').getByLabel('Année').fill('2027');
  await page.getByRole('dialog').getByRole('button', { name: 'Ouvrir l’exercice 2027' }).click();
  await expect(page.getByRole('heading', { name: 'Exercice 2027' })).toBeVisible();

  // Bank balance brought forward (opening balances are entered by the accountant).
  const accounts: { id: string; code: string }[] = await (
    await page.request.get('/api/accounts')
  ).json();
  const journals: { id: string; code: string }[] = await (
    await page.request.get('/api/journals')
  ).json();
  const account = (code: string) => accounts.find((a) => a.code === code)!.id;
  const opening = await (
    await page.request.post('/api/entries', {
      data: {
        journalId: journals.find((j) => j.code === 'OD')!.id,
        date: '2027-01-01',
        label: 'Reprise du solde bancaire au 1er janvier',
        lines: [
          { accountId: account('5321'), debit: '100000', credit: null },
          { accountId: account('10131'), debit: null, credit: '100000' },
        ],
      },
    })
  ).json();
  expect((await page.request.post(`/api/entries/${opening.id}/post`)).ok()).toBe(true);

  // 2. Two sales through the quick entry screen.
  await quickSale(page, {
    date: '2027-01-08',
    ref: 'F-001',
    client: 'Société Dar El Kitab',
    mf: '4567891D/A/M/000',
    ht: '4 000',
    tax: 'TVA19',
  });
  await quickSale(page, {
    date: '2027-01-20',
    ref: 'F-002',
    client: 'Atelier Ben Salah',
    mf: '2345678B/A/M/000',
    ht: '1 500',
    tax: 'TVA7',
  });

  // Fees with withholding (quick purchase, through the API to keep the scenario short).
  const amri = await (
    await page.request.post('/api/partners', {
      data: { kind: 'supplier', name: 'Cabinet Amri', matriculeFiscal: '3456789C/A/P/000' },
    })
  ).json();
  const fees = await (
    await page.request.post('/api/entries/quick', {
      data: {
        kind: 'purchase',
        date: '2027-01-25',
        reference: 'H-2027-01',
        partnerId: amri.id,
        lines: [{ accountId: account('622'), ht: '800', taxCode: 'TVA19' }],
        rsCode: 'RS_HON_3',
      },
    })
  ).json();
  expect((await page.request.post(`/api/entries/${fees.id}/post`)).ok()).toBe(true);

  // 3. The garage's El Fatoora invoice.
  await page.goto('/ecritures/import');
  await page.locator('input[type=file]').setInputFiles(fixture('facture-garage-2027-01.xml'));
  const invoice = page.getByRole('article', { name: 'GARAGE AUTO LAC SARL, FA-2026-0417' });
  await expect(invoice).toContainText('72 950,000');
  await invoice.getByRole('combobox', { name: /Compte de charges/ }).fill('615');
  await invoice.getByRole('combobox', { name: /Compte de charges/ }).press('Tab');
  await invoice.getByRole('button', { name: 'Comptabiliser' }).click();
  await expect(invoice).toContainText('Comptabilisée : AC-2027-0002');

  // 4. The January statement: import it and match its three operations.
  await page.goto('/banque');
  await page.locator('input[type=file]').setInputFiles(fixture('releve-biat-2027-01.pdf'));
  const statement = page.getByRole('article', { name: 'releve-biat-2027-01.pdf' });
  await statement.getByRole('combobox', { name: 'Compte comptable' }).fill('5321');
  await statement.getByRole('combobox', { name: 'Compte comptable' }).press('Tab');
  await statement.getByRole('button', { name: /Importer/ }).click();
  await expect(statement).toBeHidden();

  const panel = page.getByRole('complementary', { name: 'Rapprocher l’opération' });
  for (const [label, who] of [
    ['VIR RECU DAR EL KITAB', /Dar El Kitab/],
    ['VIR EMIS GARAGE AUTO LAC', /GARAGE AUTO LAC/],
  ] as const) {
    await page
      .getByRole('row', { name: new RegExp(label) })
      .getByRole('button', { name: 'Rapprocher' })
      .click();
    await expect(panel.getByRole('checkbox', { name: who }).first()).toBeChecked();
    await panel.getByRole('button', { name: 'Rapprocher et comptabiliser' }).click();
    await expect(page.getByText(/Opération rapprochée : BQ-2027-/).last()).toBeVisible();
  }
  await page
    .getByRole('row', { name: /COMMISSION TENUE DE COMPTE/ })
    .getByRole('button', { name: 'Rapprocher' })
    .click();
  await expect(panel.getByRole('combobox', { name: 'Compte' })).toHaveValue(/^6278 /);
  await panel.getByRole('button', { name: 'Passer l’écriture' }).click();
  await expect(page.getByText('Opération rapprochée : BQ-2027-0003')).toBeVisible();

  // 5. Trial balance: balanced, the bank equals the statement, one customer invoice is open.
  await page.goto('/etats/balance?du=2027-01-01&au=2027-01-31');
  await expect(page.getByText('Débit et crédit égaux')).toBeVisible();
  for (const [code, { closingDebit }] of Object.entries(
    expected.trialBalance as Record<string, { closingDebit: string }>,
  )) {
    await expect(page.getByRole('row', { name: new RegExp(`du compte ${code} `) })).toContainText(
      shown(closingDebit),
    );
  }

  const shot = async (name: string) => {
    if (process.env.SCREENSHOTS) {
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.screenshot({ path: `screenshots/${name}.png` });
    }
  };
  await shot('month-end-trial-balance');

  // 6. The month's summary equals the golden figures, on screen and in the API.
  await page.goto('/declaration?mois=2027-01');
  const ready = page.getByRole('region', { name: 'Prêt à déclarer' });
  await expect(ready.getByText('Crédit de TVA à reporter')).toBeVisible();
  for (const v of [
    expected.tva.collectedTotal,
    expected.tva.deductibleTotal,
    expected.tva.newCredit,
    expected.withholding.withheldTotal,
    expected.totalToPay,
  ]) {
    await expect(ready).toContainText(shown(v));
  }
  await shot('month-end-declaration');
  const api = await (await page.request.get('/api/tax/summary?month=2027-01')).json();
  expect(api.summary.warnings).toEqual([]);
  expect(api.summary.tva).toMatchObject({
    ...expected.tva,
    collected: expected.tva.collected.map((r: Record<string, unknown>) =>
      expect.objectContaining(r),
    ),
    deductible: expected.tva.deductible.map((r: Record<string, unknown>) =>
      expect.objectContaining(r),
    ),
  });
  expect(api.summary.withholding).toMatchObject({
    ...expected.withholding,
    withheld: expected.withholding.withheld.map((r: Record<string, unknown>) =>
      expect.objectContaining(r),
    ),
  });
  expect(api.summary.stampDuty).toBe(expected.stampDuty);

  // 7. Lock January; posting into it is then refused with a message.
  await page.getByRole('button', { name: 'Clôturer janvier' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Clôturer le mois' }).click();
  await expect(page.getByText(/Clôturé le .* : montants déclarés/)).toBeVisible();

  await page.goto('/ecritures/facture');
  await page.getByLabel('Date de la facture').fill('2027-01-31');
  await page.getByLabel('N° de facture').fill('F-003');
  await page.getByRole('textbox', { name: 'Montant HT, Ligne 1' }).fill('100');
  await page.getByRole('button', { name: 'Comptabiliser' }).click();
  await expect(page.getByRole('alert')).toContainText('Cette période est clôturée');
});
