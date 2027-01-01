// Manual weighing (docs/specs/fase-2-ux-offline.md §4.2 B1, B3, B4, B5; WP6). Customers C0041
// and C0045 are reserved to WP6: every weighing created here is deleted in `finally`.
const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const {
  WEIGHINGS_PAGE,
  closeCreationFollowUps,
  deleteWeighings,
  expectTouchTarget,
  openManualWeighing,
  pickCustomer,
  row,
  weighingsOf,
} = require('./helpers/weighings')

const manualCreated = (page) => page.waitForResponse((response) => response.url().includes('/api/v1/weighings/manual/') && response.request().method() === 'POST')

test.describe('Pesata manuale', () => {
  test('B1: la tara automatica conta i cassoni dal lordo e il netto salvato è corretto', async ({ page }) => {
    const created = []
    try {
      await page.goto(WEIGHINGS_PAGE)
      const flyout = await openManualWeighing(page)
      await pickCustomer(page, flyout, 'C0041')
      await flyout.locator('[data-test-subj="manual-weighing-gross"]').fill('400')

      // 400 kg with the default 150 kg per crate -> 3 crates x 5.5 kg (audit H10: the UI sent box_count=1)
      await expect(flyout.locator('[data-test-subj="manual-weighing-tare-preview"]')).toHaveValue('16.500')
      await expect(flyout.locator('[data-test-subj="manual-weighing-net-preview"]')).toHaveAttribute('data-net-kg', '383.500')

      const answered = manualCreated(page)
      await flyout.locator('[data-test-subj="manual-weighing-submit"]').click()
      const response = await answered
      expect(response.status()).toBe(201)
      const sent = response.request().postDataJSON()
      expect(sent.gross_kg).toBe('400') // a decimal string, not a float
      expect(sent).not.toHaveProperty('box_count') // the backend counts the crates
      expect(response.request().headers()['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/)
      const body = await response.json()
      created.push(body.id)
      expect(body.tare_kg).toBe('16.500')
      expect(body.net_kg).toBe('383.500')
      expect(body.box_count).toBe(3)

      await expect(flyout).toHaveCount(0)
      await page.reload()
      await expect(row(page, body.id)).toContainText('C0041')
      await expect(row(page, body.id)).toContainText('383.500')
    } finally {
      await deleteWeighings(page.request, created)
    }
  })

  test('senza cliente né lordo: ogni errore sotto il suo campo e il focus sul primo, niente inviato', async ({ page }) => {
    const sent = []
    page.on('request', (request) => { if (request.url().includes('/api/v1/weighings/manual/')) sent.push(request.url()) })
    await page.goto(WEIGHINGS_PAGE)
    const flyout = await openManualWeighing(page)
    await flyout.locator('[data-test-subj="manual-weighing-submit"]').click()
    const customer = flyout.locator('[data-test-subj="manual-weighing-customer"]')
    await expect(customer).toBeFocused()
    await expect(customer).toHaveAttribute('aria-invalid', 'true')
    await expect(flyout.locator('[data-test-subj="manual-weighing-gross"]')).toHaveAttribute('aria-invalid', 'true')
    expect(sent).toEqual([])
  })

  test('B3: 100 kg con 3 cassette forzate: tara 16,500 e netto 83,500', async ({ page }) => {
    const created = []
    try {
      await page.goto(WEIGHINGS_PAGE)
      const flyout = await openManualWeighing(page)
      await pickCustomer(page, flyout, 'C0041')
      await flyout.locator('[data-test-subj="manual-weighing-gross"]').fill('100')
      await expect(flyout.locator('[data-test-subj="manual-weighing-tare-preview"]')).toHaveValue('5.500') // one crate from the gross

      // two taps on "+": 3 crates
      await flyout.locator('[data-test-subj="manual-weighing-box-increment"]').click()
      await flyout.locator('[data-test-subj="manual-weighing-box-increment"]').click()
      await expect(flyout.locator('[data-test-subj="manual-weighing-box-count"]')).toHaveValue('3')
      await expect(flyout.locator('[data-test-subj="manual-weighing-tare-preview"]')).toHaveValue('16.500')
      await expect(flyout.locator('[data-test-subj="manual-weighing-net-preview"]')).toHaveAttribute('data-net-kg', '83.500')

      const answered = manualCreated(page)
      await flyout.locator('[data-test-subj="manual-weighing-submit"]').click()
      const response = await answered
      expect(response.status()).toBe(201)
      expect(response.request().postDataJSON().box_count).toBe(3)
      const body = await response.json()
      created.push(body.id)
      expect(body).toMatchObject({ box_count: 3, tare_kg: '16.500', net_kg: '83.500' })
    } finally {
      await deleteWeighings(page.request, created)
    }
  })

  test('B5: l\'annulla della creazione elimina la pesata', async ({ page }) => {
    const created = []
    try {
      await page.goto(WEIGHINGS_PAGE)
      const flyout = await openManualWeighing(page)
      await pickCustomer(page, flyout, 'C0045')
      await flyout.locator('[data-test-subj="manual-weighing-gross"]').fill('321')
      const answered = manualCreated(page)
      await flyout.locator('[data-test-subj="manual-weighing-submit"]').click()
      const body = await (await answered).json()
      created.push(body.id)
      // the provenance flyout, then the receipt toast, come by themselves (F2, F4): out of the way
      await closeCreationFollowUps(page)
      await expect(row(page, body.id)).toBeVisible()

      const undo = page.locator('[data-test-subj="undo-button"]')
      await expect(undo).toBeEnabled()
      await expect(undo).toContainText(new RegExp(`(Elimina la pesata|Delete weighing) ${body.id}`))
      const deleted = page.waitForResponse((response) => response.url().endsWith(`/api/v1/weighings/${body.id}/`) && response.request().method() === 'DELETE')
      await undo.click()
      expect((await deleted).status()).toBe(204)

      await expect(row(page, body.id)).toHaveCount(0)
      expect((await page.request.get(`/api/v1/weighings/${body.id}/`)).status()).toBe(404)
      await expect(undo).toBeDisabled()
    } finally {
      await deleteWeighings(page.request, created)
    }
  })
})

test.describe('Pesata manuale dal muletto @tablet', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true })

  test('@tablet B4: il mulettista crea una pesata dal flyout touch, senza prezzi né "Elimina", con bersagli da 48 px', async ({ page }) => {
    const created = []
    try {
      await loginAs(page, 'forklift')
      await page.goto(WEIGHINGS_PAGE)
      await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pesate|Weighings/)
      // prices are the office's: no column, no field
      await expect(page.getByRole('columnheader', { name: /Prezzo|Price/ })).toHaveCount(0)

      await expectTouchTarget(page.locator('[data-test-subj="manual-weighing-open"]'), 'new weighing')
      await page.locator('[data-test-subj="manual-weighing-open"]').tap()
      const flyout = page.locator('[data-test-subj="manual-weighing-flyout"]')
      await expect(flyout).toBeVisible()
      // full width on touch, and no field takes the focus (the keyboard would open)
      const box = await flyout.boundingBox()
      expect(box.width).toBeGreaterThanOrEqual(1270)
      expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT')

      await pickCustomer(page, flyout, 'C0041')
      const gross = flyout.locator('[data-test-subj="manual-weighing-gross"]')
      await expectTouchTarget(gross, 'gross')
      await gross.fill('260')
      await expect(gross).toHaveAttribute('inputmode', 'decimal')
      await expectTouchTarget(flyout.locator('[data-test-subj="manual-weighing-box-increment"]'), 'crate +')
      await expectTouchTarget(flyout.locator('[data-test-subj="manual-weighing-box-decrement"]'), 'crate −')
      await expect(flyout.locator('[data-test-subj="manual-weighing-tare-preview"]')).toHaveValue('11.000') // 2 crates
      await flyout.locator('[data-test-subj="manual-weighing-box-increment"]').tap()
      await expect(flyout.locator('[data-test-subj="manual-weighing-tare-preview"]')).toHaveValue('16.500')
      await expect(flyout.locator('[data-test-subj="weighing-price"]')).toHaveCount(0)

      const submit = flyout.locator('[data-test-subj="manual-weighing-submit"]')
      await expectTouchTarget(submit, 'save')
      const answered = manualCreated(page)
      await submit.tap()
      const response = await answered
      expect(response.status()).toBe(201)
      expect(response.request().postDataJSON()).not.toHaveProperty('applied_price_per_kg')
      const body = await response.json()
      created.push(body.id)
      expect(body).toMatchObject({ box_count: 3, net_kg: '243.500' })
      // the provenance flyout opens by itself (full width on touch), then the receipt toast
      await expect(page.locator('[data-test-subj="prov-flyout"]')).toBeVisible()
      await expectTouchTarget(page.locator('[data-test-subj="prov-cancel"]'), 'provenance cancel')
      await closeCreationFollowUps(page)

      // the forklift never deletes: neither in the row nor in the details
      const created_row = row(page, body.id)
      await expect(created_row).toBeVisible()
      await expect(created_row.locator('[data-test-subj="weighing-delete"]')).toHaveCount(0)
      await expectTouchTarget(created_row.locator('[data-test-subj="weighing-validate"]'), 'validate')
      await created_row.locator('[data-test-subj="weighing-open-details"]').tap()
      const detail = page.locator('[data-test-subj="weighing-detail-flyout"]')
      await expect(detail).toBeVisible()
      await expect(detail.locator('[data-test-subj="weighing-detail-delete"]')).toHaveCount(0)
      await expect(detail.locator('[data-test-subj="weighing-price"]')).toHaveCount(0)
      await expect(detail.locator('[data-test-subj="weighing-detail-validate"]')).toBeVisible()
      // the receipt and the provenance of the slots are there too, as touch buttons
      await expectTouchTarget(detail.locator('[data-test-subj="receipt-open"]'), 'receipt')
      await expectTouchTarget(detail.locator('[data-test-subj="prov-open"]'), 'provenance')
      await detail.locator('[data-test-subj="receipt-open"]').tap()
      const modal = page.locator('[data-test-subj="receipt-modal"]')
      await expect(modal).toBeVisible()
      await expect(detail).toHaveCount(0) // the modal replaces the details: one at a time
      await modal.locator('[data-test-subj="receipt-close"]').tap()
      await expect(modal).toHaveCount(0)
      // no undo of the creation for the forklift: the deletion is the office's
      await expect(page.locator('[data-test-subj="undo-button"]')).toBeDisabled()
    } finally {
      const admin = await apiAs('admin')
      try {
        await deleteWeighings(admin.request, created)
        expect((await weighingsOf(admin.request, 'C0041')).filter((item) => created.includes(item.id))).toEqual([])
      } finally {
        await admin.dispose()
      }
    }
  })
})
