const { test, expect } = require('@playwright/test');
const { login } = require('./authHelper');

test.beforeEach(async ({ page }) => {
  await login(page)
  await page.goto('/customers');
});

test('create customer then undo from header', async ({ page }) => {
  const suffix = Date.now().toString().slice(-6)
  const firstName = `Undo${suffix}`
  const lastName = 'E2E'

  await page.getByRole('button', { name: /New customer|Nuovo cliente/i }).click()
  await page.getByPlaceholder('Rossi', { exact: true }).fill(lastName)
  await page.getByPlaceholder('Mario', { exact: true }).fill(firstName)
  await page.getByPlaceholder('RSSMRA80A01H501U').fill('RSSMRA80A01H501U')
  await page.getByPlaceholder('+39 02 1234567').fill('021234567')
  await page.getByRole('button', { name: /Salva|Save/i }).first().click()

  await expect(page.getByRole('cell', { name: `${firstName} ${lastName}` })).toBeVisible()
  // wait for the undo button to become enabled
  const undoBtn = page.locator('button:has-text("Annulla")')
  await expect(undoBtn).toBeVisible()
  await undoBtn.click()

  // after undo the page reloads; go back to customers list and assert absent
  await page.goto('/customers')
  await expect(page.locator('main')).not.toContainText(`${firstName} ${lastName}`)
});
