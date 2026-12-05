import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp, type App } from '../src/app.js';
import { createTestDatabase, type TestDatabase } from './pg.js';
import { testConfig } from './helpers.js';

let t: TestDatabase;
let app: App;
const logLines: string[] = [];

beforeAll(async () => {
  t = await createTestDatabase();
  const stream = new Writable({
    write(chunk, _enc, cb) {
      logLines.push(chunk.toString());
      cb();
    },
  });
  app = await buildApp({
    config: testConfig(t.url, { LOG_LEVEL: 'info' }),
    pool: t.pool,
    logStream: stream,
  });
  app.post('/__probe', { schema: { body: z.object({ name: z.string().min(2) }) } }, async () => ({
    ok: true,
  }));
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await t.close();
});

describe('app skeleton', () => {
  it('I-004-01 GET /health reports the database', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', db: 'ok' });
  });

  it('I-004-02 validation errors use problem+json with field errors', async () => {
    const res = await app.inject({ method: 'POST', url: '/__probe', payload: { name: 'x' } });
    expect(res.statusCode).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    const body = res.json();
    expect(body).toMatchObject({ status: 400, title: 'Certains champs sont invalides' });
    expect(body.errors[0].path).toBe('name');
  });

  it('returns problem+json 404 for unknown routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ status: 404 });
  });

  it('I-004-03 redacts passwords and cookies in logs', async () => {
    app.log.info({ password: 'hunter2hunter2', req: { headers: { cookie: 'sid=abc' } } }, 'probe');
    const line = logLines.find((l) => l.includes('"probe"'));
    expect(line).toBeDefined();
    expect(line).not.toContain('hunter2hunter2');
    expect(line).not.toContain('sid=abc');
    expect(line).toContain('[Redacted]');
  });
});
