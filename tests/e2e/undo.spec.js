const { test, expect } = require('@playwright/test');
const { login } = require('./authHelper');

test.beforeEach(async ({ page }) => {
  await login(page)
  await page.goto('/customers');
});

test('create customer then undo from header', async ({ page }) => {
  const name = `UndoTest ${Date.now()}`
  await page.click('button:has-text("Nuovo cliente")')
  await page.fill('input[name="first_name"]', 'Undo')
  await page.fill('input[name="last_name"]', name)
  await page.click('button[type="submit"]')

  await expect(page).toHaveURL(/\/customers\/[0-9]+/)
  // wait for the undo button to become enabled
  const undoBtn = page.locator('button:has-text("Annulla")')
  await expect(undoBtn).toBeVisible()
  await undoBtn.click()

  // after undo the page reloads; go back to customers list and assert absent
  await page.goto('/customers')
  await expect(page.locator('main')).not.toContainText(name)
});
