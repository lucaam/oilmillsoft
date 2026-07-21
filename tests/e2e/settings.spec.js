const { test, expect } = require('@playwright/test');
const { login } = require('./authHelper');

test.beforeEach(async ({ page }) => {
  await login(page)
  await page.goto('/settings');
});

test('apre pagina impostazioni e salva', async ({ page }) => {
  await expect(page.locator('main h1')).toContainText(/Impostazioni|Settings/i);
  // prova salvataggio se il form esiste
  if (await page.$('button[type="submit"]')) {
    await page.click('button[type="submit"]');
    await expect(page.locator('body')).toContainText(/salvato|saved|success/i);
  }
});
