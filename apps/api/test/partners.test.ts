import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Partner } from '@compta/domain';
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

type S = Awaited<ReturnType<typeof signup>>;
const call = (s: S, method: string, url: string, payload?: object) =>
  app.inject({ method: method as 'GET', url, headers: { cookie: s.cookie }, payload });

describe('partners API', () => {
  it('creates a partner with its MF stored canonical', async () => {
    const s = await signup(app);
    const res = await call(s, 'POST', '/partners', {
      kind: 'supplier',
      name: 'Papeterie du Lac',
      matriculeFiscal: '1234567r/a/m/000',
      address: 'Les Berges du Lac, Tunis',
      rsCode: 'RS_ACH_1',
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      matriculeFiscal: '1234567RAM000',
      rsCode: 'RS_ACH_1',
      isArchived: false,
    });
  });

  it('rejects an invalid MF or an unknown RS code', async () => {
    const s = await signup(app);
    const bad = await call(s, 'POST', '/partners', {
      kind: 'client',
      name: 'X SARL',
      matriculeFiscal: '12AB',
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.body).toContain('Matricule fiscal invalide');
    const rs = await call(s, 'POST', '/partners', {
      kind: 'supplier',
      name: 'Y SARL',
      rsCode: 'RS_99',
    });
    expect(rs.json().code).toBe('RS_CODE_UNKNOWN');
  });

  it('I-021-01 the same MF twice in a company is a 409, in two companies it is fine', async () => {
    const a = await signup(app);
    const b = await signup(app);
    const body = { kind: 'client', name: 'Atelier Ben Salah', matriculeFiscal: '7654321CAM000' };
    expect((await call(a, 'POST', '/partners', body)).statusCode).toBe(201);
    const dup = await call(a, 'POST', '/partners', {
      ...body,
      name: 'Autre nom',
      matriculeFiscal: '7654321C/A/M/000',
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe('PARTNER_MF_TAKEN');
    expect((await call(b, 'POST', '/partners', body)).statusCode).toBe(201);
    // Individuals without an MF never collide.
    for (const name of ['Mme Sana Trabelsi', 'M. Karim Jaziri']) {
      expect((await call(a, 'POST', '/partners', { kind: 'client', name })).statusCode).toBe(201);
    }
  });

  it('I-021-02 search by name (accents ignored) or MF (separators ignored), filtered by kind', async () => {
    const s = await signup(app);
    for (const p of [
      { kind: 'client', name: 'Société Dar El Kitab', matriculeFiscal: '1111111AAM000' },
      { kind: 'supplier', name: 'Électricité STEG', matriculeFiscal: '2222222BAP000' },
      { kind: 'both', name: 'Groupe Hamdi', matriculeFiscal: null },
    ]) {
      await call(s, 'POST', '/partners', p);
    }
    const names = async (qs: string) =>
      ((await call(s, 'GET', `/partners${qs}`)).json() as Partner[]).map((p) => p.name);
    expect(await names('?q=societe')).toEqual(['Société Dar El Kitab']);
    expect(await names('?q=electricite')).toEqual(['Électricité STEG']);
    expect(await names('?q=2222222b/a')).toEqual(['Électricité STEG']);
    expect(await names('?kind=client')).toEqual(['Groupe Hamdi', 'Société Dar El Kitab']);
    expect(await names('?kind=supplier')).toEqual(['Électricité STEG', 'Groupe Hamdi']);
  });

  it('updates and archives; archived partners leave the default list', async () => {
    const s = await signup(app);
    const p: Partner = (
      await call(s, 'POST', '/partners', { kind: 'client', name: 'Client A' })
    ).json();
    const upd = await call(s, 'PUT', `/partners/${p.id}`, {
      kind: 'both',
      name: 'Client A SARL',
      isArchived: true,
    });
    expect(upd.json()).toMatchObject({ kind: 'both', name: 'Client A SARL', isArchived: true });
    expect((await call(s, 'GET', '/partners')).json()).toEqual([]);
    expect((await call(s, 'GET', '/partners?archived=true')).json()).toHaveLength(1);
  });

  it('another company’s partner is not found', async () => {
    const a = await signup(app);
    const b = await signup(app);
    const p: Partner = (
      await call(a, 'POST', '/partners', { kind: 'client', name: 'Client A' })
    ).json();
    expect((await call(b, 'GET', `/partners/${p.id}`)).statusCode).toBe(404);
    expect(
      (await call(b, 'PUT', `/partners/${p.id}`, { kind: 'client', name: 'Pirate' })).statusCode,
    ).toBe(404);
  });
});
