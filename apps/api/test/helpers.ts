import type { App } from '../src/app.js';
import type { Config } from '../src/config.js';

export function testConfig(databaseUrl: string, overrides: Partial<Config> = {}): Config {
  return {
    NODE_ENV: 'test',
    PORT: 0,
    DATABASE_URL: databaseUrl,
    SESSION_SECRET: 'test-secret-test-secret-test-secret',
    WEB_ORIGIN: 'http://localhost:5173',
    LOG_LEVEL: 'silent',
    TRUST_PROXY: false,
    AI_PROVIDER: 'anthropic',
    AI_MODEL: 'claude-haiku-5-5',
    AI_FALLBACK_MODEL: 'claude-sonnet-5-5',
    AI_TIMEOUT_MS: 20000,
    ...overrides,
  };
}

let counter = 0;

/** Signs up a fresh company and returns its session cookie. */
export async function signup(app: App, overrides: Record<string, string> = {}) {
  counter += 1;
  const body = {
    companyName: `Société ${counter}`,
    matriculeFiscal: `000000${counter}A/M/A/000`,
    email: `user${counter}-${Date.now()}@test.tn`,
    password: 'correct-horse-battery',
    ...overrides,
  };
  // A distinct client address per sign-up: the route is rate limited per IP.
  const res = await app.inject({
    method: 'POST',
    url: '/auth/signup',
    payload: body,
    remoteAddress: `10.0.${Math.floor(counter / 250) % 250}.${(counter % 250) + 1}`,
  });
  if (res.statusCode !== 201) throw new Error(`signup failed: ${res.statusCode} ${res.body}`);
  const cookie = res.cookies.find((c) => c.name === 'sid');
  const { userId, tenantId } = res.json() as { userId: string; tenantId: string };
  return {
    cookie: `sid=${cookie!.value}`,
    userId,
    tenantId,
    email: body.email,
    password: body.password,
  };
}
