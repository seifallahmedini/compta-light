import { expect, type Page } from '@playwright/test';
import { currentYear, uploadDocument } from './owner';

export const year = currentYear();
export const month = `${year}-03`;
export const PDF = 'facture-papeterie.pdf';

/** A tiny made-up PDF: each file is different, the app refuses a file it already holds. */
export const proof = (name: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from(`%PDF-1.4\n% synthetic ${name} ${Math.random()}\n%%EOF\n`),
});

export async function company(
  page: Page,
  opts: { rsSale: 'match' | 'other' | 'none'; ai?: boolean },
) {
  expect((await page.request.post('/api/fiscal-years', { data: { year } })).ok()).toBe(true);
  const accounts = (await (await page.request.get('/api/accounts')).json()) as {
    id: string;
    code: string;
  }[];
  const acc = (code: string) => accounts.find((a) => a.code === code)!.id;
  const post = async (url: string, data: object) => {
    const res = await page.request.post(url, { data });
    expect(res.ok(), await res.text()).toBe(true);
    const { id } = (await res.json()) as { id: string };
    expect((await page.request.post(`/api/entries/${id}/post`)).ok()).toBe(true);
  };
  if (opts.rsSale !== 'none') {
    const client = await page.request.post('/api/partners', {
      data: {
        kind: 'client',
        name: 'Société Lac Informatique',
        matriculeFiscal: '7654321C/A/M/000',
      },
    });
    expect(client.ok(), await client.text()).toBe(true);
    const { id: partnerId } = (await client.json()) as { id: string };
    // 840,336 + 19 % TVA = 1 000,000 TTC: 1,5 % withheld is exactly the certificate's 15,000.
    await post('/api/entries/quick', {
      kind: 'sale',
      date: `${month}-10`,
      reference: 'FV-1',
      partnerId,
      lines: [
        {
          accountId: acc('706'),
          ht: opts.rsSale === 'match' ? '840.336' : '9500',
          taxCode: 'TVA19',
        },
      ],
      rsCode: opts.rsSale === 'match' ? 'RS_ACH_15' : 'RS_HON_3',
    });
  }
  // A purchase with its document.
  const doc = await uploadDocument(page, PDF, 'application/pdf');
  const booked = await page.request.post(`/api/documents/${doc.id}/confirm`, {
    data: {
      kind: 'quick',
      input: {
        kind: 'purchase',
        date: `${month}-04`,
        reference: 'F-1',
        partnerName: 'Papeterie du Lac',
        lines: [{ accountId: acc('604'), ht: '100', taxCode: 'TVA19' }],
        stamp: '1',
      },
      post: true,
    },
  });
  expect(booked.ok(), await booked.text()).toBe(true);
  if (opts.ai) {
    expect(
      (await page.request.put('/api/owner/ai-settings', { data: { enabled: true } })).ok(),
    ).toBe(true);
  }
}
