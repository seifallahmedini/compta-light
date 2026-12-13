import { expect, test } from '../fixtures/tenant';
import { asOwner, uploadDocument } from '../fixtures/owner';
import { PDF, company, month, proof, year } from '../fixtures/month';

/**
 * The monthly close, as the owner does it: documents and proofs of one month, the retenue
 * compared with the certificates, the due date, then the lock. The API runs with AI_FAKE=cafe:
 * a certificate is read as a made-up one (payer "Société Lac Informatique", base 1 000,000 at
 * 1,5 % = 15,000), a bank statement is never read.
 */

/** Due date of the month's return, the way the page words it (weekends move to Monday). */
const dueText = (day: number) => {
  const d = new Date(Date.UTC(year, 3, day));
  const weekday = d.getUTCDay();
  if (weekday === 6) d.setUTCDate(day + 2);
  if (weekday === 0) d.setUTCDate(day + 1);
  return `${d.getUTCDate()} avril ${year}`;
};

test('E-801 a full month: documents, certificate read and linked, statement, ready, closed', async ({
  page,
  tenant: _t,
}) => {
  await company(page, { rsSale: 'match', ai: true });
  const booked = (await (await page.request.get(`/api/owner/months/${month}`)).json()) as {
    rs: { lines: { bookedAmount: string }[] };
  };
  expect(booked.rs.lines[0]!.bookedAmount).toBe('15.000');

  await asOwner(page, `/gerant/mois/${month}`);
  await expect(page.getByRole('heading', { level: 1, name: `Mars ${year}` })).toBeVisible();
  const gaps = page.getByRole('region', { name: 'À compléter' });
  await expect(gaps.getByText('1 certificat de retenue manquant')).toBeVisible();
  await expect(gaps.getByText('Relevé bancaire manquant')).toBeVisible();

  // The certificate is read; the sheet offers it in one tap, with the sale it belongs to.
  await page.getByLabel('Ajouter un certificat').setInputFiles(proof('certificat-lac.pdf'));
  const sheet = page.getByRole('dialog');
  await expect(sheet.locator('.slip-who')).toHaveText('Société Lac Informatique');
  await sheet.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Certificat enregistré')).toBeVisible();

  await page.getByLabel('Ajouter le relevé').setInputFiles(proof('releve-mars.pdf'));
  await expect(page.getByRole('region', { name: 'À compléter' })).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Certificats de retenue à la source' }).getByText('Complet'),
  ).toBeVisible();
  await expect(page.locator('.due-date')).toHaveText(dueText(28));

  await page.getByRole('button', { name: 'Clôturer le mois' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/verrouille le mois/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Clôturer malgré tout' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Clôturer le mois' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Mars ${year}` })).toBeVisible();
  await expect(page.locator('.month-closed')).toBeVisible();

  const after = (await (await page.request.get(`/api/owner/months/${month}`)).json()) as {
    closed: boolean;
  };
  expect(after.closed).toBe(true);
  await page.goto('/gerant/mois');
  await expect(page.getByRole('link', { name: `Ouvrir Mars ${year}` })).toContainText('Clôturé');
});

test('E-802 a certificate that differs from the booked retenue is flagged, and closing is a choice', async ({
  page,
  tenant: _t,
}) => {
  await company(page, { rsSale: 'other', ai: true });
  await asOwner(page, `/gerant/mois/${month}`);

  await page.getByLabel('Ajouter un certificat').setInputFiles(proof('certificat-lac.pdf'));
  const sheet = page.getByRole('dialog');
  // Not a clear match: the fields open and the owner picks the sale herself.
  await sheet.getByRole('radio').first().check();
  await expect(sheet.getByText('Les montants ne correspondent pas')).toBeVisible();
  await expect(sheet.getByText(/Rien n’est corrigé/)).toBeVisible();
  await sheet.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Certificat enregistré')).toBeVisible();
  await page.getByLabel('Ajouter le relevé').setInputFiles(proof('releve-mars.pdf'));

  const gaps = page.getByRole('region', { name: 'À compléter' });
  await expect(gaps.getByText('1 certificat d’un montant différent')).toBeVisible();

  await page.getByRole('button', { name: 'Clôturer le mois' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('1 certificat d’un montant différent')).toBeVisible();
  await dialog.getByRole('button', { name: 'Clôturer malgré tout' }).click();
  await expect(page.locator('.month-closed')).toBeVisible();

  const events = (await (await page.request.get('/api/audit-events')).json()) as {
    events: { action: string; details: { accepted?: { code: string }[] } }[];
  };
  const closed = events.events.find((e) => e.action === 'month.closed');
  expect(closed?.details.accepted).toContainEqual({ code: 'CERTIFICATE_MISMATCH', count: 1 });
});

test('E-803 the due date is the 28th until the owner says she files online, then the 20th', async ({
  page,
  tenant: _t,
}) => {
  expect((await page.request.post('/api/fiscal-years', { data: { year } })).ok()).toBe(true);
  await asOwner(page, `/gerant/mois/${month}`);
  await expect(page.getByText('Déclarez-vous en ligne ?')).toBeVisible();
  await expect(page.locator('.due-date')).toHaveText(dueText(28));
  await page.getByRole('button', { name: 'Oui, en ligne' }).click();
  await expect(page.getByText('Déclarez-vous en ligne ?')).toHaveCount(0);
  await expect(page.locator('.due-date')).toHaveText(dueText(20));
  // The answer is kept: the question does not come back.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: `Mars ${year}` })).toBeVisible();
  await expect(page.getByText('Déclarez-vous en ligne ?')).toHaveCount(0);
});

test('E-804 an invoice in dollars stays in the inbox, is listed with its currency and blocks the month', async ({
  page,
  tenant: _t,
}) => {
  expect((await page.request.post('/api/fiscal-years', { data: { year } })).ok()).toBe(true);
  const doc = await uploadDocument(page, PDF, 'application/pdf');
  const merged = await page.request.post(`/api/__test/documents/${doc.id}/suggestions`, {
    data: {
      date: { value: `${month}-05`, text: `05/03/${year}` },
      currency: { value: 'USD', text: 'USD' },
    },
  });
  expect(merged.ok(), await merged.text()).toBe(true);

  await asOwner(page, `/gerant/mois/${month}`);
  const gaps = page.getByRole('region', { name: 'À compléter' });
  await expect(
    gaps.getByText('1 facture en devise : indiquez son montant en dinars'),
  ).toBeVisible();
  await expect(gaps.getByText(`${PDF} : USD`)).toBeVisible();

  await page.getByRole('button', { name: 'Clôturer le mois' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('À régler avant de clôturer')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Clôturer le mois' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Clôturer malgré tout' })).toHaveCount(0);
});
