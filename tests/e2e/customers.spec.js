const { test, expect } = require('@playwright/test');
const { login } = require('./authHelper');

test.beforeEach(async ({ page }) => {
  await login(page)
  await page.goto('/customers');
});

test('lista clienti visibile', async ({ page }) => {
  await expect(page.locator('main h1')).toContainText(/Clienti|Customers/i);
});

test('crea cliente via UI', async ({ page }) => {
  await page.click('a[href*="/customers/new"]');
  await page.fill('input[name="name"]', 'Playwright Demo Customer');
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL(/\/customers\/[0-9]+/);
  await expect(page.locator('main h1')).toContainText('Playwright Demo Customer');
});
