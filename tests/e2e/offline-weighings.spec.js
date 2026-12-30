// Weighings without a network (docs/specs/fase-2-ux-offline.md §4.2 I7-I9; WP6): a lost answer
// replayed with the same key, a weighing created and validated offline, the online-only
// actions. Customers C0042 and C0043 are reserved to WP6; what is created is deleted in `finally`.
const { test, expect } = require('@playwright/test')
const { SEED_PERSONAL_DATA, dumpIndexedDb, goOffline, goOnline } = require('./helpers/offline')
const { openRowMenu } = require('./helpers/lists')
const { WEIGHINGS_PAGE, deleteWeighings, openManualWeighing, pickCustomer, row, weighingsOf } = require('./helpers/weighings')

const MANUAL = '**/api/v1/weighings/manual/'

test.describe('Pesate offline', () => {
  test('I7: la prima risposta persa: il reinvio ha la stessa Idempotency-Key e crea una sola pesata', async ({ page }) => {
    const created = []
    const keys = []
    try {
      let first = true
      await page.route(MANUAL, async (route) => {
        keys.push(route.request().headers()['idempotency-key'])
        if (first) {
          first = false
          await route.fetch() // the server creates it ...
          await route.abort('failed') // ... and the answer is lost
          return
        }
        await route.continue()
      })
      await page.goto(WEIGHINGS_PAGE)
      const flyout = await openManualWeighing(page)
      await pickCustomer(page, flyout, 'C0042')
      await flyout.locator('[data-test-subj="manual-weighing-gross"]').fill('333')
      const replayed = page.waitForResponse((response) => response.url().includes('/api/v1/weighings/manual/') && response.headers()['idempotent-replayed'] === 'true', { timeout: 30_000 })
      await flyout.locator('[data-test-subj="manual-weighing-submit"]').click()

      // waiting on the device: a provisional row, no undo
      await expect(flyout).toHaveCount(0)
      const response = await replayed
      expect(response.status()).toBe(201)
      expect(keys).toHaveLength(2)
      expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/)
      expect(keys[1]).toBe(keys[0])
      await expect(page.locator('[data-test-subj="undo-button"]')).toBeDisabled()

      const mine = (await weighingsOf(page.request, 'C0042')).filter((item) => item.gross_kg === '333.000')
      created.push(...mine.map((item) => item.id))
      expect(mine).toHaveLength(1) // exactly one weighing on the server
      await expect(row(page, mine[0].id)).toBeVisible({ timeout: 20_000 })
      await expect(page.locator('[data-test-subj^="weighing-row-pending-"]')).toHaveCount(0)
    } finally {
      await page.unroute(MANUAL)
      await deleteWeighings(page.request, created)
    }
  })

  test('I8: offline crea una pesata e la valida dalla riga provvisoria; online la dipendenza si risolve', async ({ page, context }) => {
    const created = []
    const writes = []
    try {
      await page.goto(WEIGHINGS_PAGE)
      const flyout = await openManualWeighing(page)
      await pickCustomer(page, flyout, 'C0043') // chosen online: the name stays in memory only
      await flyout.locator('[data-test-subj="manual-weighing-gross"]').fill('251')
      await goOffline(context, page)
      page.on('request', (request) => {
        if (request.url().includes('/api/v1/weighings') && request.method() !== 'GET') writes.push(request.url())
      })
      await flyout.locator('[data-test-subj="manual-weighing-submit"]').click()
      await expect(flyout).toHaveCount(0)

      const provisional = page.locator('[data-test-subj^="weighing-row-pending-"]')
      await expect(provisional).toHaveCount(1)
      await expect(provisional).toContainText('C0043')
      await expect(provisional.locator('[data-test-subj="row-sync-pending"]')).toBeVisible()
      await provisional.locator('[data-test-subj="weighing-validate"]').click()
      await expect(provisional.locator('[data-test-subj="weighing-status"]')).toHaveText(/Validazione in attesa|Validation waiting/)
      expect(writes).toEqual([]) // nothing left the device

      // the outbox body has ids and kilos, never the customer's name
      expect(JSON.stringify((await dumpIndexedDb(page)).outbox)).not.toMatch(SEED_PERSONAL_DATA)
      expect(JSON.stringify((await dumpIndexedDb(page)).outbox)).not.toContain('Cliente E2E')

      await goOnline(context, page)
      await expect(provisional).toHaveCount(0, { timeout: 20_000 })
      await expect.poll(async () => (await weighingsOf(page.request, 'C0043')).filter((item) => item.gross_kg === '251.000').map((item) => item.is_validated), { timeout: 20_000 })
        .toEqual([true])
      const mine = (await weighingsOf(page.request, 'C0043')).filter((item) => item.gross_kg === '251.000')
      created.push(...mine.map((item) => item.id))
      await expect(row(page, mine[0].id).locator('[data-test-subj="weighing-status"]')).toHaveText(/Validata|Validated/)
    } finally {
      await context.setOffline(false)
      await deleteWeighings(page.request, created)
    }
  })

  test('I9: offline eliminazione, prezzo e rigenera QR sono disabilitati con "Non disponibile offline"', async ({ page, context }) => {
    const writes = []
    await page.goto(WEIGHINGS_PAGE)
    // In a full run many specs create weighings; e2e-W5 is not on the first page (see
    // weighings-price.spec.js header). Search by source_ref to bring it into view.
    await page.locator('[data-test-subj="data-table-search"]').fill('e2e-W5')
    const line = row(page, 'e2e-W5')
    await expect(line).toHaveCount(1)
    await goOffline(context, page)
    try {
      page.on('request', (request) => {
        if (request.url().includes('/api/v1/') && request.method() !== 'GET') writes.push(request.url())
      })
      await openRowMenu(line)
      for (const name of [/^(Elimina|Delete)/, /^(Rigenera link pubblico|Reissue public link)/, /^(Modifica prezzo|Edit price)/]) {
        const item = page.getByRole('menuitem', { name })
        await expect(item).toBeDisabled()
        await expect(item).toContainText(/Non disponibile offline|Not available offline/)
      }
      await page.keyboard.press('Escape')

      await line.locator('[data-test-subj="weighing-open-details"]').click()
      const detail = page.locator('[data-test-subj="weighing-detail-flyout"]')
      await expect(detail.locator('[data-test-subj="weighing-price-save"]')).toBeDisabled()
      await expect(detail.locator('[data-test-subj="weighing-price"]')).toBeDisabled()
      await expect(detail.locator('[data-test-subj="weighing-price-save-offline-reason"]')).toHaveText(/Non disponibile offline|Not available offline/)
      for (const subject of ['weighing-detail-delete', 'weighing-detail-reissue-public-link']) {
        await expect(detail.locator(`[data-test-subj="${subject}"]`)).toBeDisabled()
        await expect(detail.locator(`[data-test-subj="${subject}-offline-reason"]`)).toBeVisible()
      }
      expect(writes).toEqual([])
    } finally {
      await goOnline(context, page)
    }
  })
})
