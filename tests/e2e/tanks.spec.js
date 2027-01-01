const { test, expect } = require('@playwright/test')
const { csrfHeaders } = require('./authHelper')
const { expectNoHorizontalScroll, undoLast } = require('./helpers/lists')
const { kgPattern, stockApi } = require('./helpers/stock')

// Tanks and movements: J3, J4 and E7 of the catalog (docs/specs/fase-2-ux-offline.md §4.2), on
// the page of ADM-2 (amministrazione-sian-pacchetti.md §4.5): the movements are immutable, a
// mistake is reversed with a reason and never deleted.

// the tanks list is paginated and the E2E database keeps the tanks of the earlier runs and specs:
// look a tank up through the list's search, never on the first page
async function searchTanks(page, text) {
  await page.locator('[data-test-subj="tanks-table"] [data-test-subj="data-table-search"]').fill(text)
}

async function expectTankListed(page, name) {
  await searchTanks(page, name)
  await expect(page.locator('[data-test-subj="tanks-table"]')).toContainText(name)
}

test.describe('Botti e serbatoi', () => {
  test('J4: mostra le botti del seed e crea una nuova botte che resta salvata', async ({ page }) => {
    const code = `E2E${Date.now().toString().slice(-5)}`
    let tankId = null
    try {
      await page.goto('/tanks')
      await expect(page.getByRole('heading', { level: 1 })).toContainText(/Botti|Tanks/i)
      // the seed's tanks, searched: the tanks of the earlier specs push them past the first page
      await expectTankListed(page, 'Botte Nord')
      await expectTankListed(page, 'Botte Sud')
      await searchTanks(page, '')

      await page.locator('[data-test-subj="tanks-new"]').click()
      await page.locator('[data-test-subj="tanks-form-code"]').fill(code)
      await page.locator('[data-test-subj="tanks-form-name"]').fill('Botte E2E')
      await page.locator('[data-test-subj="tanks-form-capacity"]').fill('500')
      const created = page.waitForResponse((response) => response.url().includes('/api/v1/storage-tanks/') && response.request().method() === 'POST')
      await page.locator('[data-test-subj="tanks-form-save"]').click()
      tankId = (await (await created).json()).id
      await searchTanks(page, code)
      await expect(page.locator(`[data-test-subj="tanks-row-${code}"]`)).toBeVisible()

      await page.reload()
      await searchTanks(page, code)
      await expect(page.locator(`[data-test-subj="tanks-row-${code}"]`)).toBeVisible()
      expect((await (await page.request.get(`/api/v1/storage-tanks/${tankId}/`)).json()).capacity_liters).toBe('500.00')
    } finally {
      if (tankId) await page.request.delete(`/api/v1/storage-tanks/${tankId}/`, { headers: await csrfHeaders(page.request) })
    }
  })

  // ADM-4: the capacity in kg the SIAN container registry (ANAGSILO) asks for, never on the tablet
  test('ADM-4: la capacità in kg si indica alla creazione e si cambia dalla lista', async ({ page }) => {
    const code = `E2K${Date.now().toString().slice(-5)}`
    let tankId = null
    try {
      await page.goto('/tanks')
      await page.locator('[data-test-subj="tanks-new"]').click()
      await page.locator('[data-test-subj="tanks-form-code"]').fill(code)
      await page.locator('[data-test-subj="tanks-form-name"]').fill('Botte capacità kg')
      await page.locator('[data-test-subj="tanks-form-capacity"]').fill('500')
      await page.locator('[data-test-subj="tanks-form-capacity-kg"]').fill('458')
      const created = page.waitForResponse((response) => response.url().includes('/api/v1/storage-tanks/') && response.request().method() === 'POST')
      await page.locator('[data-test-subj="tanks-form-save"]').click()
      const body = await (await created).json()
      tankId = body.id
      expect(body.capacity_kg).toBe('458.00')
      await searchTanks(page, code)
      const row = page.locator(`[data-test-subj="tanks-row-${code}"]`)
      await expect(row.locator(`[data-test-subj="tanks-capacity-kg-${code}"]`)).toContainText(kgPattern('458'))

      await row.locator('[data-test-subj="tanks-capacity-kg-edit"]').click()
      const modal = page.locator('[data-test-subj="sian-tank-capacity-modal"]')
      await modal.locator('[data-test-subj="sian-tank-capacity-input"]').fill('460,5')
      const saved = page.waitForResponse((response) => response.url().endsWith(`/api/v1/storage-tanks/${tankId}/`) && response.request().method() === 'PATCH')
      await modal.locator('[data-test-subj="sian-tank-capacity-save"]').click()
      expect((await saved).status()).toBe(200)
      await expect(modal).toHaveCount(0)
      await expect(row.locator(`[data-test-subj="tanks-capacity-kg-${code}"]`)).toContainText(kgPattern('460.5'))
      expect((await (await page.request.get(`/api/v1/storage-tanks/${tankId}/`)).json()).capacity_kg).toBe('460.50')
    } finally {
      if (tankId) await page.request.delete(`/api/v1/storage-tanks/${tankId}/`, { headers: await csrfHeaders(page.request) })
    }
  })

  test('J4: un movimento compare con i kg, si filtra per tipo e si storna con un motivo (non si elimina)', async ({ page }) => {
    const s = stockApi(page)
    const tank = await s.createTank({ capacity: '500' })
    const customer = await s.customer()
    const { movement } = await s.openingBalance({ tank, customer, kg: '12.50' })

    await page.goto('/tanks')
    const recent = page.locator('[data-test-subj="tanks-recent-movements"]')
    const row = recent.locator(`[data-test-subj="tanks-recent-row-${movement.id}"]`)
    await expect(row).toContainText(kgPattern('12.50'))
    await recent.locator('[data-test-subj="data-table-chip-withdrawals"]').click()
    await expect(row).toHaveCount(0)
    await recent.locator('[data-test-subj="data-table-chip-adjustments"]').click()
    await expect(row).toBeVisible()
    // the chip is in the address: a reload keeps it
    await expect(page).toHaveURL(/tank-movements-recent\.chips=adjustments/)
    await page.reload()
    await expect(recent.locator('[data-test-subj="data-table-chip-adjustments"]')).toHaveAttribute('aria-pressed', 'true')

    await searchTanks(page, tank.code)
    await page.locator(`[data-test-subj="tanks-row-${tank.code}"] [data-test-subj="tanks-detail-open"]`).click()
    const detail = page.locator(`[data-test-subj="tanks-detail-${tank.code}"]`)
    const inDetail = detail.locator(`[data-test-subj="tanks-movement-row-${movement.id}"]`)
    await inDetail.locator('[data-test-subj="tanks-reverse-movement"]').click()
    await page.locator('[data-test-subj="tanks-reverse-reason"]').fill('Giacenza iniziale inserita per errore')
    const reversed = page.waitForResponse((response) => response.url().endsWith(`/tank-movements/${movement.id}/reverse/`))
    await page.locator('[data-test-subj="tanks-reverse-confirm"]').click()
    expect((await reversed).status()).toBe(201)
    await expect(inDetail.locator('[data-test-subj="tanks-movement-reversed"]')).toBeVisible()
    await expect(inDetail.locator('[data-test-subj="tanks-reverse-movement"]')).toHaveCount(0)
    expect((await page.request.get(`/api/v1/tank-movements/${movement.id}/`)).status()).toBe(200) // still there
    expect(await s.ownerKg(tank, customer)).toBe('0.00')
  })

  // the hidden captions of the drawer's tables once stretched the panel past the window: the
  // whole panel scrolled and its footer rose to the middle, with blank space under it
  test('J4: il dettaglio di una botte con molti movimenti scorre nel corpo, il piede resta in fondo', async ({ page }) => {
    const s = stockApi(page)
    const tank = await s.createTank({ capacity: '1000' })
    for (let i = 0; i < 12; i += 1) await s.openingBalance({ tank, customer: await s.customer(), kg: '3.50' })

    await page.goto('/tanks')
    await searchTanks(page, tank.code)
    await page.locator(`[data-test-subj="tanks-row-${tank.code}"] [data-test-subj="tanks-detail-open"]`).click()
    const detail = page.locator(`[data-test-subj="tanks-detail-${tank.code}"]`)
    // the server's pages, ten movements each: 12 make two, with 10 rows on the first page
    await expect(detail.locator('[data-test-subj="tanks-movements-pager-2"]')).toBeVisible()
    await expect(detail.locator('[data-test-subj^="tanks-movement-row-"]')).toHaveCount(10)
    // the date and time on one line
    await expect(detail.locator('[data-test-subj^="tanks-movement-row-"] td').first()).toHaveCSS('white-space', 'nowrap')

    const layout = () => detail.evaluate((content) => {
      const body = content.querySelector('.mantine-Drawer-body')
      return {
        bodyOverflows: body.scrollHeight > body.clientHeight,
        bodyScrollTop: body.scrollTop,
        contentScrolls: content.scrollHeight > content.clientHeight + 1,
        contentScrollTop: content.scrollTop,
        footerGap: Math.round(window.innerHeight - content.lastElementChild.getBoundingClientRect().bottom),
      }
    })
    expect(await layout()).toMatchObject({ bodyOverflows: true, contentScrolls: false, footerGap: 0 })
    await detail.locator('.mantine-Drawer-body').hover()
    for (let i = 0; i < 10; i += 1) await page.mouse.wheel(0, 600)
    await expect.poll(async () => (await layout()).bodyScrollTop).toBeGreaterThan(0)
    expect(await layout()).toMatchObject({ contentScrollTop: 0, footerGap: 0 })
    await detail.locator('[data-test-subj="tanks-movements-pager-2"]').click()
    await expect(detail.locator('[data-test-subj^="tanks-movement-row-"]')).toHaveCount(2)
    expect(await layout()).toMatchObject({ contentScrollTop: 0, footerGap: 0 })
  })

  test("E7: l'annullamento della creazione di una botte la toglie dal server", async ({ page }) => {
    const code = `U${Date.now().toString().slice(-6)}`
    let tankId = null
    try {
      await page.goto('/tanks')
      await expectTankListed(page, 'Botte Nord')
      await searchTanks(page, '')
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
      tankId = null
      await expect(page.locator(`[data-test-subj="tanks-row-${code}"]`)).toHaveCount(0)
    } finally {
      if (tankId) await page.request.delete(`/api/v1/storage-tanks/${tankId}/`, { headers: await csrfHeaders(page.request) })
    }
  })

  test('@phone J3: i movimenti sono card e la pagina non scorre di lato', async ({ page }) => {
    // a movement of its own, the newest of the list: the seed's load is pushed off the first
    // page by the movements the other specs record (deliveries, molenda, deposits)
    const s = stockApi(page)
    const tank = await s.createTank({ capacity: '500' })
    const { movement } = await s.openingBalance({ tank, kg: '7.50' })
    await page.goto('/tanks')
    // the full run makes more tanks than a page (the seed's Botte Nord may be on the next one):
    // the table is there with this test's own tank, found by its code
    await page.locator('[data-test-subj="tanks-table"] [data-test-subj="data-table-search"]').fill(tank.code)
    await expect(page.locator('[data-test-subj="tanks-table"]')).toContainText(tank.code)
    const table = page.locator('[data-test-subj="tanks-recent-movements"] [data-test-subj="data-table"]')
    await expect(table.locator('[data-test-subj="data-table-cards"]')).toBeVisible()
    await expect(table.locator(`[data-test-subj="tanks-recent-row-${movement.id}"]`)).toContainText(kgPattern('7.50'))
    await expect(page.getByRole('button', { name: /delete/i })).toHaveCount(0)
    await expectNoHorizontalScroll(page)
  })
})
