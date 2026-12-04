import type { Config } from '../src/config.js';

export function testConfig(databaseUrl: string, overrides: Partial<Config> = {}): Config {
  return {
    NODE_ENV: 'test',
    PORT: 0,
    DATABASE_URL: databaseUrl,
    SESSION_SECRET: 'test-secret-test-secret-test-secret',
    WEB_ORIGIN: 'http://localhost:5173',
    LOG_LEVEL: 'info',
    ...overrides,
  };
}
