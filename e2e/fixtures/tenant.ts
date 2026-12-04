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
    const tenant = (await created.json()) as TestTenant;
    const login = await page.request.post('/api/auth/login', {
      data: { email: tenant.email, password: tenant.password },
    });
    expect(login.ok()).toBeTruthy();
    await use(tenant);
  },
});

export { expect };
