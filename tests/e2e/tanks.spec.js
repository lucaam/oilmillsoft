const { test, expect } = require('@playwright/test')

test.describe('Botti e serbatoi', () => {
  test('mostra le botti del seed e crea una nuova botte che resta salvata', async ({ page }) => {
    const code = `E2E${Date.now().toString().slice(-5)}`

    await page.goto('/tanks')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Botti|Tanks/i)
    await expect(page.locator('main')).toContainText('Botte Nord')
    await expect(page.locator('main')).toContainText('Botte Sud')

    await page.locator('[data-test-subj="tanks-new"]').click()
    await page.locator('[data-test-subj="tanks-form-code"]').fill(code)
    await page.locator('[data-test-subj="tanks-form-name"]').fill('Botte E2E')
    await page.locator('[data-test-subj="tanks-form-capacity"]').fill('500')
    await page.locator('[data-test-subj="tanks-form-save"]').click()
    await expect(page.locator('main')).toContainText(code)

    await page.reload()
    await expect(page.locator('main')).toContainText(code)
  })

  test('un movimento registrato compare con i litri e si può eliminare', async ({ page }) => {
    const note = `e2e-${Date.now().toString().slice(-6)}`
    await page.goto('/tanks')
    await expect(page.locator('main')).toContainText('Botte Nord')

    await page.locator('[data-test-subj="tanks-new-movement"]').click()
    const tankSelect = page.locator('[data-test-subj="tanks-movement-tank"]')
    const nord = await tankSelect.locator('option', { hasText: 'Botte Nord' }).getAttribute('value')
    await tankSelect.selectOption(nord)
    await page.locator('[data-test-subj="tanks-movement-type"]').selectOption('load')
    await page.locator('[data-test-subj="tanks-movement-liters"]').fill('12.5')
    await page.locator('[data-test-subj="tanks-movement-notes"]').fill(note)
    await page.locator('[data-test-subj="tanks-movement-save"]').click()

    const row = page.locator('tbody tr', { hasText: note })
    await expect(row).toContainText(/12[.,]5 L/)
    await row.locator('[data-test-subj="tanks-delete-movement"]').click()
    await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
    await expect(page.locator('tbody tr', { hasText: note })).toHaveCount(0)
  })
})
