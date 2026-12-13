import { defineConfig, devices } from '@playwright/test';

const API_PORT = 3100;
const WEB_PORT = 5174;
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/compta_e2e';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'fr-TN',
    // Most suites work in the books: start with the full (accountant) navigation. The owner
    // space has its own suite, which clears this.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: `http://localhost:${WEB_PORT}`,
          localStorage: [{ name: 'compta-view', value: 'accountant' }],
        },
      ],
    },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'pnpm --filter @compta/api start:e2e',
      url: `http://localhost:${API_PORT}/health`,
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
      env: {
        NODE_ENV: 'test',
        PORT: String(API_PORT),
        DATABASE_URL: E2E_DATABASE_URL,
        SESSION_SECRET: 'e2e-secret-e2e-secret-e2e-secret-e2e',
        WEB_ORIGIN: `http://localhost:${WEB_PORT}`,
        LOG_LEVEL: 'warn',
        // Automatic reading answers with a made-up café ticket (apps/api/src/ai/fake.ts).
        AI_FAKE: 'cafe',
      },
      cwd: '..',
    },
    {
      command: `pnpm --filter @compta/web exec vite --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: !process.env.CI,
      env: { API_URL: `http://localhost:${API_PORT}` },
      cwd: '..',
    },
  ],
});
