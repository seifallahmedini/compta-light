import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { tenants } from '../src/db/schema/index.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { signup, testConfig } from './helpers.js';
import { ledgerCompany } from './ledger-fixtures.js';

let t: TestDatabase;
let app: App;
beforeAll(async () => {
  t = await createTestDatabase();
  app = await buildApp({ config: testConfig(t.url), pool: t.pool });
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await t.close();
});

type Co = Awaited<ReturnType<typeof ledgerCompany>>;
const call = (co: { cookie: string }, method: string, url: string, payload?: object) =>
  app.inject({ method: method as 'GET', url, headers: { cookie: co.cookie }, payload });

describe('supplier memory and AI consent columns', () => {
  it('I-701 a partner keeps its usual TVA rate', async () => {
    const co: Co = await ledgerCompany(app, t);
    const res = await call(co, 'POST', '/partners', {
      kind: 'supplier',
      name: 'Tunisie Télécom',
      defaultTaxCode: 'TVA19',
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().defaultTaxCode).toBe('TVA19');
    const list = (await call(co, 'GET', '/partners')).json();
    expect(list[0].defaultTaxCode).toBe('TVA19');
    const bad = await call(co, 'POST', '/partners', {
      kind: 'supplier',
      name: 'Autre',
      defaultTaxCode: 'TVA15',
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe('TAX_CODE_UNKNOWN');
  });

  it('I-702 automatic reading starts off for a new company', async () => {
    const s = await signup(app);
    const [row] = await t.db
      .select({ at: tenants.aiReadingEnabledAt, by: tenants.aiReadingEnabledBy })
      .from(tenants)
      .where(eq(tenants.id, s.tenantId));
    expect(row).toEqual({ at: null, by: null });
  });
});
