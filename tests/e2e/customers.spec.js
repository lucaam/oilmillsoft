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
  const suffix = Date.now().toString().slice(-6)
  const firstName = `PW${suffix}`
  const lastName = 'Demo'

  await page.getByRole('button', { name: /New customer|Nuovo cliente/i }).click()
  await page.getByPlaceholder('Rossi', { exact: true }).fill(lastName)
  await page.getByPlaceholder('Mario', { exact: true }).fill(firstName)
  await page.getByPlaceholder('RSSMRA80A01H501U').fill('RSSMRA80A01H501U')
  await page.getByPlaceholder('+39 02 1234567').fill('021234567')
  await page.getByPlaceholder('Garibaldi').fill('Garibaldi')
  await page.getByPlaceholder('12 oppure 12/A').fill('12')

  await page.getByRole('button', { name: /Salva|Save/i }).first().click()
  await expect(page.getByRole('cell', { name: `${firstName} ${lastName}` })).toBeVisible()
});
