const { test, expect } = require('@playwright/test')
const { csrfHeaders } = require('./authHelper')
const { expectNoHorizontalScroll, undoLast } = require('./helpers/lists')

// Tanks and movements: J3, J4 and E7 of the catalog (docs/specs/fase-2-ux-offline.md §4.2).

async function createMovementFromUi(page, note, liters = '12.5') {
  await page.locator('[data-test-subj="tanks-new-movement"]').click()
  const tankSelect = page.locator('[data-test-subj="tanks-movement-tank"]')
  const nord = await tankSelect.locator('option', { hasText: 'Botte Nord' }).getAttribute('value')
  await tankSelect.selectOption(nord)
  await page.locator('[data-test-subj="tanks-movement-type"]').selectOption('load')
  await page.locator('[data-test-subj="tanks-movement-liters"]').fill(liters)
  await page.locator('[data-test-subj="tanks-movement-notes"]').fill(note)
  const created = page.waitForResponse((response) => response.url().includes('/api/v1/tank-movements/') && response.request().method() === 'POST')
  await page.locator('[data-test-subj="tanks-movement-save"]').click()
  const response = await created
  expect(response.status()).toBe(201)
  return response.json()
}

test.describe('Botti e serbatoi', () => {
  test('J4: mostra le botti del seed e crea una nuova botte che resta salvata', async ({ page }) => {
    const code = `E2E${Date.now().toString().slice(-5)}`
    let tankId = null
    try {
      await page.goto('/tanks')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(/Botti|Tanks/i)
      await expect(page.locator('main')).toContainText('Botte Nord')
      await expect(page.locator('main')).toContainText('Botte Sud')

      await page.locator('[data-test-subj="tanks-new"]').click()
      await page.locator('[data-test-subj="tanks-form-code"]').fill(code)
      await page.locator('[data-test-subj="tanks-form-name"]').fill('Botte E2E')
      await page.locator('[data-test-subj="tanks-form-capacity"]').fill('500')
      const created = page.waitForResponse((response) => response.url().includes('/api/v1/storage-tanks/') && response.request().method() === 'POST')
      await page.locator('[data-test-subj="tanks-form-save"]').click()
      tankId = (await (await created).json()).id
      await expect(page.locator(`[data-test-subj="tanks-card-${code}"]`)).toBeVisible()

      await page.reload()
      await expect(page.locator(`[data-test-subj="tanks-card-${code}"]`)).toBeVisible()
      expect((await (await page.request.get(`/api/v1/storage-tanks/${tankId}/`)).json()).capacity_liters).toBe('500.00')
    } finally {
      if (tankId) await page.request.delete(`/api/v1/storage-tanks/${tankId}/`, { headers: await csrfHeaders(page.request) })
    }
  })

  test('J4: un movimento registrato compare con i litri, si filtra per tipo e si può eliminare', async ({ page }) => {
    const note = `e2e-${Date.now().toString().slice(-6)}`
    await page.goto('/tanks')
    await expect(page.locator('main')).toContainText('Botte Nord')
    const movement = await createMovementFromUi(page, note)

    const row = page.locator(`[data-test-subj="tanks-movement-row-${movement.id}"]`)
    await expect(row).toContainText(/12[.,]5 L/)
    await page.locator('[data-test-subj="data-table-chip-unload"]').click()
    await expect(row).toHaveCount(0)
    await page.locator('[data-test-subj="data-table-chip-load"]').click()
    await expect(row).toBeVisible()
    // the chip is in the address: a reload keeps it
    await expect(page).toHaveURL(/tank-movements\.q=movement_type/)
    await page.reload()
    await expect(page.locator('[data-test-subj="data-table-chip-load"]')).toHaveAttribute('aria-pressed', 'true')

    await row.locator('[data-test-subj="tanks-delete-movement"]').click()
    await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
    await expect(row).toHaveCount(0)
    expect((await page.request.get(`/api/v1/tank-movements/${movement.id}/`)).status()).toBe(404)
  })

  test("E7: l'annullamento della creazione di una botte e di un movimento li toglie dal server", async ({ page }) => {
    const code = `U${Date.now().toString().slice(-6)}`
    let tankId = null
    let movementId = null
    try {
      await page.goto('/tanks')
      await expect(page.locator('main')).toContainText('Botte Nord')

      await test.step('Tank creation, then undo', async () => {
        await page.locator('[data-test-subj="tanks-new"]').click()
        await page.locator('[data-test-subj="tanks-form-code"]').fill(code)
        await page.locator('[data-test-subj="tanks-form-name"]').fill('Botte da annullare')
        await page.locator('[data-test-subj="tanks-form-capacity"]').fill('300')
        const created = page.waitForResponse((response) => response.url().includes('/api/v1/storage-tanks/') && response.request().method() === 'POST')
        await page.locator('[data-test-subj="tanks-form-save"]').click()
        tankId = (await (await created).json()).id
        expect((await page.request.get(`/api/v1/storage-tanks/${tankId}/`)).status()).toBe(200)
        const undone = await undoLast(page)
        expect(undone.url()).toContain(`/storage-tanks/${tankId}/`)
        expect(undone.status()).toBe(204)
        expect((await page.request.get(`/api/v1/storage-tanks/${tankId}/`)).status()).toBe(404)
        await expect(page.locator(`[data-test-subj="tanks-card-${code}"]`)).toHaveCount(0)
      })

      await test.step('Movement creation, then undo', async () => {
        movementId = (await createMovementFromUi(page, `undo-${code}`, '3.25')).id
        expect((await page.request.get(`/api/v1/tank-movements/${movementId}/`)).status()).toBe(200)
        const undone = await undoLast(page)
        expect(undone.url()).toContain(`/tank-movements/${movementId}/`)
        expect((await page.request.get(`/api/v1/tank-movements/${movementId}/`)).status()).toBe(404)
        await expect(page.locator(`[data-test-subj="tanks-movement-row-${movementId}"]`)).toHaveCount(0)
      })
    } finally {
      const headers = await csrfHeaders(page.request)
      if (movementId) await page.request.delete(`/api/v1/tank-movements/${movementId}/`, { headers })
      if (tankId) await page.request.delete(`/api/v1/storage-tanks/${tankId}/`, { headers })
    }
  })

  test('@phone J3: i movimenti sono card e la pagina non scorre di lato', async ({ page }) => {
    await page.goto('/tanks')
    await expect(page.locator('main')).toContainText('Botte Nord')
    const table = page.locator('[data-test-subj="data-table"]')
    await expect(table.locator('.euiTableHeaderMobile')).toBeVisible()
    await expect(table.locator('tbody tr', { hasText: 'Carico seed E2E' })).toBeVisible()
    await expect(table.locator('[data-test-subj="tanks-delete-movement"]').first()).toBeVisible()
    await expectNoHorizontalScroll(page)
  })
})
