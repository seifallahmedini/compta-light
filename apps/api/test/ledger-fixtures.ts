import { eq } from 'drizzle-orm';
import type { App } from '../src/app.js';
import { accounts, journals } from '../src/db/schema/index.js';
import type { TestDatabase } from './pg.js';
import { signup } from './helpers.js';

/** A company with the 2027 fiscal year open, and handy ids. */
export async function ledgerCompany(
  app: App,
  t: TestDatabase,
  overrides: Record<string, string> = {},
) {
  const s = await signup(app, overrides);
  const res = await app.inject({
    method: 'POST',
    url: '/fiscal-years',
    headers: { cookie: s.cookie },
    payload: { year: 2027 },
  });
  if (res.statusCode !== 201) throw new Error(res.body);
  const accountRows = await t.db
    .select({ id: accounts.id, code: accounts.code })
    .from(accounts)
    .where(eq(accounts.tenantId, s.tenantId));
  const journalRows = await t.db
    .select({ id: journals.id, code: journals.code })
    .from(journals)
    .where(eq(journals.tenantId, s.tenantId));
  const account = (code: string) => accountRows.find((a) => a.code === code)!.id;
  const journal = (code: string) => journalRows.find((j) => j.code === code)!.id;
  return { ...s, account, journal };
}
