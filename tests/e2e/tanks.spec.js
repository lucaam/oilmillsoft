const { test, expect } = require('@playwright/test');
const { login } = require('./authHelper');

test.beforeEach(async ({ page }) => {
  await login(page)
  await page.goto('/tanks');
});

test('lista botti/tanks e CRUD minimo', async ({ page }) => {
  await expect(page.locator('main h1')).toContainText(/Botti|Tanks/i);
  if (await page.$('a[href*="/tanks/new"]')) {
    await page.click('a[href*="/tanks/new"]');
    await page.fill('input[name="name"]', 'Demo Tank');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/tanks\/[0-9]+/);
  }
});
