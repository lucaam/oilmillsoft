const { test, expect } = require('@playwright/test');
const { login } = require('./authHelper');

test.beforeEach(async ({ page }) => {
  await login(page)
  await page.goto('/weighings');
});

test('modifica prezzo e totale e salva', async ({ page }) => {
  await page.waitForSelector('main h1')
  await expect(page.locator('main h1')).toContainText(/Pesate|Weighings/i)

  // find first weighing row
  const row = page.locator('table tbody tr').first()
  await expect(row).toBeVisible()

  // find price input and total input inside the row
  const priceInput = row.locator('td').nth(5).locator('input[type="number"]').first()
  const totalInput = row.locator('td').nth(5).locator('input[type="number"]').nth(1)
  const saveButton = row.locator('td').nth(5).locator('button').filter({ hasText: /Salva|Save/ }).first()

  // If inputs not present (e.g., no permission), skip
  if ((await priceInput.count()) === 0) {
    test.skip()
    return
  }

  await priceInput.fill('9.99')
  // total should update automatically; still set explicitly to be deterministic
  await totalInput.fill(''+(9.99 *  Number(await row.locator('td').nth(2).innerText())))
  await saveButton.click()

  // wait for the table to refresh and show the new price
  await page.waitForTimeout(800)
  const priceText = await row.locator('td').nth(5).innerText()
  expect(priceText).toContain('9.99')
});
