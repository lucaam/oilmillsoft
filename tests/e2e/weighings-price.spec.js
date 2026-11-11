const { test, expect } = require('@playwright/test')

test.describe('Prezzo delle pesate', () => {
  test('il prezzo al kg aggiorna il totale e resta salvato dopo il reload', async ({ page }) => {
    await page.goto('/weighings')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pesate|Weighings/i)

    // Seed weighing e2e-W5: Giuseppe D'Angelo, validated, 410 kg.
    const row = () => page.locator('[data-test-subj="weighing-row-e2e-W5"]')
    await expect(row()).toHaveCount(1)

    await row().getByRole('spinbutton', { name: 'Prezzo al kg' }).fill('0.25')
    await expect(row().getByRole('spinbutton', { name: 'Totale' })).toHaveValue('102.50')

    const saved = page.waitForResponse((resp) => /\/api\/v1\/weighings\/\d+\/$/.test(resp.url()) && resp.request().method() === 'PATCH')
    await row().getByRole('button', { name: 'Salva' }).click()
    expect((await saved).status()).toBe(200)

    await page.reload()
    await expect(row().getByRole('spinbutton', { name: 'Prezzo al kg' })).toHaveValue('0.25')
  })
})
