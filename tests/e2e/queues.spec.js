const { test, expect } = require('@playwright/test');
const { login } = require('./authHelper');

test.beforeEach(async ({ page }) => {
  await login(page)
  await page.goto('/queue');
});

test('mostra code e permette aggiunta', async ({ page }) => {
  await page.waitForSelector('main h1')
  await expect(page.locator('main h1')).toContainText(/Coda Attiva|Queue/i);
  // tentativo di creare una coda (se UI disponibile)
  if (await page.$('a[href*="/queues/new"]')) {
    await page.click('a[href*="/queues/new"]');
    await page.fill('input[name="name"]', 'Demo Queue');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/queues\/[0-9]+/);
  }
});
