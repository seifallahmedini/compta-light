import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FiscalYear } from '@compta/domain';
import { buildApp, type App } from '../src/app.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { signup, testConfig } from './helpers.js';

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

const open = (cookie: string, year: unknown) =>
  app.inject({ method: 'POST', url: '/fiscal-years', headers: { cookie }, payload: { year } });

describe('fiscal years', () => {
  it('I-012-01 opening a fiscal year creates 12 open monthly periods', async () => {
    const s = await signup(app);
    const res = await open(s.cookie, 2027);
    expect(res.statusCode).toBe(201);
    const fy: FiscalYear = res.json();
    expect(fy).toMatchObject({ year: 2027, startDate: '2027-01-01', endDate: '2027-12-31' });
    expect(fy.periods).toHaveLength(12);
    expect(fy.periods.every((p) => p.status === 'open')).toBe(true);
    expect(fy.periods[1]).toMatchObject({
      month: 2,
      startDate: '2027-02-01',
      endDate: '2027-02-28',
    });
  });

  it('I-012-02 the same year cannot be opened twice', async () => {
    const s = await signup(app);
    expect((await open(s.cookie, 2026)).statusCode).toBe(201);
    const again = await open(s.cookie, 2026);
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('FISCAL_YEAR_EXISTS');
  });

  it('I-012-03 lists fiscal years in order with their periods, per company', async () => {
    const a = await signup(app);
    const b = await signup(app);
    await open(a.cookie, 2027);
    await open(a.cookie, 2026);
    await open(b.cookie, 2026);
    const res = await app.inject({
      method: 'GET',
      url: '/fiscal-years',
      headers: { cookie: a.cookie },
    });
    const years: FiscalYear[] = res.json();
    expect(years.map((y) => y.year)).toEqual([2026, 2027]);
    expect(years.every((y) => y.periods.length === 12)).toBe(true);
  });

  it('validates the year', async () => {
    const s = await signup(app);
    expect((await open(s.cookie, 1999)).statusCode).toBe(400);
    expect((await open(s.cookie, 'deux mille')).statusCode).toBe(400);
  });
});
