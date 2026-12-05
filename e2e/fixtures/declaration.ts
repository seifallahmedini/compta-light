import type { APIRequestContext } from '@playwright/test';

/** March 2027 with sales, purchases (one with RS, one fixed asset) and one draft left over. */
export async function seedDeclaration(request: APIRequestContext) {
  await request.post('/api/fiscal-years', { data: { year: 2027 } });
  const accounts: { id: string; code: string }[] = await (
    await request.get('/api/accounts')
  ).json();
  const account = (code: string) => accounts.find((a) => a.code === code)!.id;
  const partner = async (kind: string, name: string, matriculeFiscal?: string) =>
    (await (await request.post('/api/partners', { data: { kind, name, matriculeFiscal } })).json())
      .id as string;

  let n = 0;
  const invoice = async (
    kind: 'sale' | 'purchase',
    date: string,
    lines: [code: string, ht: string, tax: string][],
    extra: Record<string, unknown> = {},
    post = true,
  ) => {
    const draft = await request.post('/api/entries/quick', {
      data: {
        kind,
        date,
        reference: `${kind === 'sale' ? 'F' : 'A'}-${String(++n).padStart(3, '0')}`,
        lines: lines.map(([code, ht, taxCode]) => ({ accountId: account(code), ht, taxCode })),
        stamp: kind === 'sale' ? '1' : null,
        ...extra,
      },
    });
    if (!draft.ok()) throw new Error(await draft.text());
    const { id } = await draft.json();
    if (post) {
      const posted = await request.post(`/api/entries/${id}/post`);
      if (!posted.ok()) throw new Error(await posted.text());
    }
    return id as string;
  };

  const darElKitab = await partner('client', 'Société Dar El Kitab', '1234567R/A/M/000');
  const export_ = await partner('client', 'Acme Europe');
  const amri = await partner('supplier', 'Cabinet Amri', '7654321B/A/P/000');
  const benAli = await partner('supplier', 'Bureau Ben Ali', '2345678C/A/P/000');
  const immo = await partner('supplier', 'Informatique Plus', '3456789D/A/M/000');

  await invoice('sale', '2027-03-04', [['705', '4200', 'TVA19']], { partnerId: darElKitab });
  await invoice('sale', '2027-03-11', [['705', '1350', 'TVA7']], { partnerId: darElKitab });
  await invoice('sale', '2027-03-18', [['705', '9800', 'EXO']], { partnerId: export_ });
  await invoice('purchase', '2027-03-06', [['622', '1500', 'TVA19']], {
    partnerId: amri,
    rsCode: 'RS_HON_3',
  });
  await invoice('purchase', '2027-03-09', [['613', '900', 'TVA19']], {
    partnerId: benAli,
    rsCode: 'RS_LOY_10',
  });
  await invoice('purchase', '2027-03-21', [['2282', '2600', 'TVA19']], { partnerId: immo });
  const draft = await invoice('sale', '2027-03-28', [['705', '300', 'TVA19']], {}, false);
  return { draft };
}
