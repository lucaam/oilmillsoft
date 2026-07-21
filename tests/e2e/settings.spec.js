const { test, expect } = require('@playwright/test');
const { login, logout, createUser } = require('./authHelper');

test.beforeEach(async ({ page }) => {
  await login(page)
  const suffix = Date.now().toString().slice(-6)
  await createUser(page, {
    username: `app.admin.${suffix}`,
    password: 'Password123!',
    first_name: 'App',
    last_name: 'Admin',
    email: `app.admin.${suffix}@example.com`,
    role: 'admin',
  })
  await logout(page)
  await login(page, `app.admin.${suffix}`, 'Password123!')
  await page.goto('/#/settings');
});

test('apre pagina impostazioni e salva', async ({ page }) => {
  await expect(page.getByRole('heading', { name: /Impostazioni|Settings/i }).first()).toBeVisible();
  // prova salvataggio se il form esiste
  if (await page.$('button[type="submit"]')) {
    await page.click('button[type="submit"]');
    await expect(page.locator('body')).toContainText(/salvat|saved|success/i);
  }
});
