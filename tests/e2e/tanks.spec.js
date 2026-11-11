const { test, expect } = require('@playwright/test')

test.describe('Botti e serbatoi', () => {
  test('mostra le botti del seed e crea una nuova botte che resta salvata', async ({ page }) => {
    const code = `E2E${Date.now().toString().slice(-5)}`

    await page.goto('/tanks')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Botti|Tanks/i)
    await expect(page.locator('main')).toContainText('Botte Nord')
    await expect(page.locator('main')).toContainText('Botte Sud')

    await page.getByRole('button', { name: 'Nuova botte' }).click()
    await page.getByLabel('Codice botte').fill(code)
    await page.getByLabel('Nome', { exact: true }).fill('Botte E2E')
    await page.getByLabel('Capacità').fill('500')
    await page.getByRole('button', { name: 'Salva botte' }).click()
    await expect(page.locator('main')).toContainText(code)

    await page.reload()
    await expect(page.locator('main')).toContainText(code)
  })
})
