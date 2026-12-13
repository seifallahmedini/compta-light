import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';
import { documents, rsCertificates, tenants } from '../src/db/schema/index.js';
import { withTenant } from '../src/db/withTenant.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { signup, testConfig } from './helpers.js';
import { eq } from 'drizzle-orm';

let t: TestDatabase;
let app: App;
let a: Awaited<ReturnType<typeof signup>>;
let b: Awaited<ReturnType<typeof signup>>;

beforeAll(async () => {
  t = await createTestDatabase();
  app = await buildApp({ config: testConfig(t.url), pool: t.pool });
  await app.ready();
  a = await signup(app, { companyName: 'Alpha' });
  b = await signup(app, { companyName: 'Beta' });
});
afterAll(async () => {
  await app.close();
  await t.close();
});

const doc = (tenantId: string, over: Partial<typeof documents.$inferInsert> = {}) => ({
  tenantId,
  kind: 'bank_statement' as const,
  month: '2026-11',
  originalName: 'releve.pdf',
  mime: 'application/pdf',
  size: 10,
  fileHash: Math.random().toString(16),
  content: Buffer.from('x'),
  ...over,
});

describe('monthly close: schema', () => {
  it('I-801 certificates and statements are isolated per tenant', async () => {
    const [d] = await withTenant(t.db, a.tenantId, (tx) =>
      tx.insert(documents).values(doc(a.tenantId)).returning(),
    );
    await withTenant(t.db, a.tenantId, (tx) =>
      tx.insert(rsCertificates).values({
        tenantId: a.tenantId,
        documentId: d!.id,
        payerName: 'Client A',
        month: '2026-11',
        base: '1000.000',
        rateBp: 150,
        amount: '15.000',
      }),
    );
    expect(
      await withTenant(t.db, a.tenantId, (tx) => tx.select().from(rsCertificates)),
    ).toHaveLength(1);
    expect(
      await withTenant(t.db, b.tenantId, (tx) => tx.select().from(rsCertificates)),
    ).toHaveLength(0);
    const seenByB = await withTenant(t.db, b.tenantId, (tx) => tx.select().from(documents));
    expect(seenByB.map((x) => x.id)).not.toContain(d!.id);
    // A tenant cannot write a certificate for another tenant.
    await expect(
      withTenant(t.db, b.tenantId, (tx) =>
        tx.insert(rsCertificates).values({
          tenantId: a.tenantId,
          documentId: d!.id,
          payerName: 'x',
          month: '2026-11',
          base: '1.000',
          rateBp: 150,
          amount: '0.015',
        }),
      ),
    ).rejects.toThrow();
  });

  it('a certificate or a statement needs a month, and the month must be valid', async () => {
    await expect(
      withTenant(t.db, a.tenantId, (tx) =>
        tx.insert(documents).values(doc(a.tenantId, { month: null })),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(t.db, a.tenantId, (tx) =>
        tx.insert(documents).values(doc(a.tenantId, { kind: 'rs_certificate', month: '2026-13' })),
      ),
    ).rejects.toThrow();
    // Receipts keep a null month.
    await expect(
      withTenant(t.db, a.tenantId, (tx) =>
        tx.insert(documents).values(doc(a.tenantId, { kind: 'receipt', month: null })),
      ),
    ).resolves.toBeDefined();
  });

  it('a certificate is evidence: only its sale link can be updated', async () => {
    const [d] = await withTenant(t.db, a.tenantId, (tx) =>
      tx
        .insert(documents)
        .values(doc(a.tenantId, { kind: 'rs_certificate' }))
        .returning(),
    );
    const [c] = await withTenant(t.db, a.tenantId, (tx) =>
      tx
        .insert(rsCertificates)
        .values({
          tenantId: a.tenantId,
          documentId: d!.id,
          payerName: 'Client A',
          month: '2026-11',
          base: '1000.000',
          rateBp: 150,
          amount: '15.000',
        })
        .returning(),
    );
    await expect(
      withTenant(t.db, a.tenantId, (tx) =>
        tx.update(rsCertificates).set({ amount: '99.000' }).where(eq(rsCertificates.id, c!.id)),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(t.db, a.tenantId, (tx) =>
        tx.update(rsCertificates).set({ entryId: null }).where(eq(rsCertificates.id, c!.id)),
      ),
    ).resolves.toBeDefined();
  });

  it('the remote-declaration status starts unknown', async () => {
    const [row] = await withTenant(t.db, a.tenantId, (tx) =>
      tx.select({ r: tenants.remoteDeclaration }).from(tenants),
    );
    expect(row!.r).toBeNull();
  });
});
