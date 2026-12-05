import { test as base, expect } from '@playwright/test';

export interface TestTenant {
  tenantId: string;
  email: string;
  password: string;
}

/**
 * `tenant`: a fresh company per test, created through the test-support API,
 * with the browser already signed in as its owner.
 */
export const test = base.extend<{ tenant: TestTenant }>({
  tenant: async ({ page }, use) => {
    const created = await page.request.post('/api/__test/tenants');
    expect(created.ok()).toBeTruthy();
    // The response also starts the session (cookie shared with the page).
    const tenant = (await created.json()) as TestTenant;
    await use(tenant);
  },
});

export { expect };
