// The life of a weighing on the weighings page (docs/specs/fase-2-ux-offline.md §4.2 B2, C1-C3,
// E5; WP6): manual tare, customer assignment (registry and quick creation), validation and its
// undo. Data reserved to WP6: customers C0041-C0045 and the weighings without a customer
// e2e-W9 ... e2e-W12, restored in `finally`.
const { test, expect } = require('@playwright/test')
const { apiAs, loginAs, withSetting } = require('./authHelper')
const { goOffline, goOnline } = require('./helpers/offline')
const {
  WEIGHINGS_PAGE,
  assignCustomer,
  closeCreationFollowUps,
  customerByNumber,
  deleteWeighings,
  openManualWeighing,
  pickCustomer,
  resetWeighing,
  row,
  weighingById,
  weighingByRef,
  weighingsOf,
} = require('./helpers/weighings')

const { millDay } = require('./helpers/credits')
const { api } = require('./helpers/fase2')

const manualPosts = (page) => page.waitForResponse((response) => response.url().includes('/api/v1/weighings/manual/') && response.request().method() === 'POST')

test.describe('Pesate: tara, cliente, validazione', () => {
  test('B2: una tara manuale non confermata è rifiutata dal server senza creare nulla; confermata va', async ({ page }) => {
    const created = []
    try {
      const before = (await weighingsOf(page.request, 'C0044')).length
      await page.goto(WEIGHINGS_PAGE)
      const flyout = await openManualWeighing(page)
      await pickCustomer(page, flyout, 'C0044')
      await flyout.locator('[data-test-subj="manual-weighing-gross"]').fill('400')
      await flyout.locator('[data-test-subj="manual-weighing-tare-mode-manual"]').click()
      await flyout.locator('[data-test-subj="manual-weighing-tare"]').fill('20')
      await expect(flyout.locator('[data-test-subj="manual-weighing-net-preview"]')).toHaveAttribute('data-net-kg', '380.000')

      await test.step('Not confirmed: 400 tare_confirmed, no weighing', async () => {
        const refused = manualPosts(page)
        await flyout.locator('[data-test-subj="manual-weighing-submit"]').click()
        const response = await refused
        expect(response.status()).toBe(400)
        expect(await response.json()).toHaveProperty('tare_confirmed')
        expect(response.request().postDataJSON()).toMatchObject({ tare_kg: '20', tare_confirmed: false })
        await expect(flyout).toContainText(/Conferma la tara manuale|Confirm the manual tare|tare_confirmed/)
        expect((await weighingsOf(page.request, 'C0044')).length).toBe(before)
      })

      await test.step('Confirmed: 201 with a 380 net, there after the reload', async () => {
        await flyout.locator('[data-test-subj="manual-weighing-tare-confirmed"]').check()
        const accepted = manualPosts(page)
        await flyout.locator('[data-test-subj="manual-weighing-submit"]').click()
        const response = await accepted
        expect(response.status()).toBe(201)
        const body = await response.json()
        created.push(body.id)
        expect(body).toMatchObject({ tare_kg: '20.000', net_kg: '380.000' })
        expect((await weighingsOf(page.request, 'C0044')).length).toBe(before + 1)
        await page.reload()
        await expect(row(page, body.id)).toContainText('380.000')
      })
    } finally {
      await deleteWeighings(page.request, created)
    }
  })

  test('C1: e2e-W9 riceve il cliente C0041 dalla modale, poi viene validata e diventa un suggerimento', async ({ page }) => {
    await loginAs(page, 'admin')
    const w9 = await weighingByRef(page.request, 'e2e-W9')
    expect(w9.customer).toBeNull()
    try {
      await page.goto(WEIGHINGS_PAGE)
      const line = row(page, 'e2e-W9')
      await expect(line).toContainText(/Senza cliente|No customer/)

      await test.step('Assign customer: a modal, not a combobox in the cell', async () => {
        await expect(line.getByRole('combobox')).toHaveCount(0)
        await line.locator('[data-test-subj="weighing-assign"]').click()
        const modal = page.locator('[data-test-subj="assign-customer-modal"]')
        await expect(modal).toBeVisible()
        await pickCustomer(page, modal, 'C0041')
        const assigned = page.waitForResponse((response) => response.url().endsWith(`/weighings/${w9.id}/assign-customer/`))
        await modal.locator('[data-test-subj="weighing-assign-submit"]').click()
        const response = await assigned
        expect(response.status()).toBe(200)
        expect(response.request().headers()['if-match']).toBe(`"${w9.version}"`)
        await expect(modal).toHaveCount(0)
        await expect(line).toContainText('C0041')
        await expect(line.locator('[data-test-subj="weighing-status"]')).toHaveText(/Da validare|To be validated|To validate/)
      })

      await test.step('Validate: "Validated by e2e.admin", also after the reload', async () => {
        await line.locator('[data-test-subj="weighing-validate"]').click()
        await expect(line.locator('[data-test-subj="weighing-status"]')).toHaveText(/Validata|Validated/)
        await expect(line).toContainText('e2e.admin')
        await page.reload()
        await expect(line.locator('[data-test-subj="weighing-status"]')).toHaveText(/Validata|Validated/)
        await expect(line).toContainText('e2e.admin')
        // one primary action: now "Queue"
        await expect(line.locator('[data-test-subj="weighing-enqueue"]')).toBeVisible()
      })

      const stored = await weighingById(page.request, w9.id)
      expect(stored).toMatchObject({ is_validated: true, validated_by_username: 'e2e.admin', customer: { customer_number: 'C0041' } })
      const suggestions = await (await page.request.get('/api/v1/queue-tickets/suggestions/')).json()
      const suggestion = (suggestions.results ?? suggestions).find((item) => item.customer_number === 'C0041')
      expect(suggestion, 'suggestion of C0041').toBeTruthy()
      expect(suggestion.weighing_ids).toContain(w9.id)
    } finally {
      await resetWeighing(page.request, w9.id)
    }
  })

  test('C2: il mulettista crea il cliente al volo (solo nome e cognome) e lo associa a e2e-W10', async ({ page }) => {
    const admin = await apiAs('admin')
    const w10 = await weighingByRef(admin.request, 'e2e-W10')
    let customerId = null
    try {
      await loginAs(page, 'forklift')
      await page.goto(WEIGHINGS_PAGE)
      const line = row(page, 'e2e-W10')
      await line.locator('[data-test-subj="weighing-assign"]').click()
      const modal = page.locator('[data-test-subj="assign-customer-modal"]')
      await modal.locator('[data-test-subj="weighing-quick-customer"]').click()
      await modal.locator('[data-test-subj="quick-customer-first-name"]').fill('Rapida')
      await modal.locator('[data-test-subj="quick-customer-last-name"]').fill('Muletto')
      const assigned = page.waitForResponse((response) => response.url().endsWith(`/weighings/${w10.id}/assign-customer/`))
      await modal.locator('[data-test-subj="quick-customer-submit"]').click()
      const response = await assigned
      expect(response.status()).toBe(200)
      // the outbox sends the two names only (§3.8), flagged as a quick creation, with a key and the version seen
      expect(response.request().postDataJSON()).toEqual({ create_customer: { first_name: 'Rapida', last_name: 'Muletto', quick_create: true } })
      expect(response.request().headers()['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/)
      await expect(line.locator('[data-test-subj="row-sync-pending"]')).toHaveCount(0, { timeout: 15_000 })

      const stored = await weighingById(admin.request, w10.id)
      expect(stored.customer).toBeTruthy()
      customerId = stored.customer.id
      expect(stored.customer.full_name).toBe('Rapida Muletto')
      await expect(line).toContainText(stored.customer.customer_number)
      const customer = await (await admin.get(`/api/v1/customers/${customerId}/`)).json()
      expect(customer.data_quality.needs_correction).toBe(true) // "Da correggere": no address yet
    } finally {
      await resetWeighing(admin.request, w10.id)
      if (customerId) {
        const removed = await admin.delete(`/api/v1/customers/${customerId}/`)
        expect([204, 404]).toContain(removed.status())
      }
      await admin.dispose()
    }
  })

  test('C2b: anche l\'ufficio crea il cliente al volo da una pesata, con la stessa operazione, anche offline', async ({ page, context }) => {
    // The office used to bypass the outbox with an online-only call: the queued request lacked
    // quick_create and the backend validated a full customer (400 address). Here the office is
    // offline: the creation waits in the outbox and goes when the network is back.
    const admin = await apiAs('admin')
    const w10 = await weighingByRef(admin.request, 'e2e-W10')
    let customerId = null
    try {
      await loginAs(page, 'office')
      await page.goto(WEIGHINGS_PAGE)
      await expect(row(page, 'e2e-W10')).toHaveCount(1)
      // offline the list comes from the read cache, whose projection has no source_ref (§3.8):
      // the row is then `weighing-row-<id>`
      const line = page.locator(`[data-test-subj="weighing-row-e2e-W10"], [data-test-subj="weighing-row-${w10.id}"]`)
      await goOffline(context, page)
      await line.locator('[data-test-subj="weighing-assign"]').click()
      const modal = page.locator('[data-test-subj="assign-customer-modal"]')
      await modal.locator('[data-test-subj="weighing-quick-customer"]').click()
      await modal.locator('[data-test-subj="quick-customer-first-name"]').fill('Rapida')
      await modal.locator('[data-test-subj="quick-customer-last-name"]').fill('Ufficio')
      await modal.locator('[data-test-subj="quick-customer-submit"]').click()
      await expect(modal).toHaveCount(0)
      await expect(line.locator('[data-test-subj="row-sync-pending"]')).toBeVisible()
      expect((await weighingById(admin.request, w10.id)).customer).toBeFalsy() // nothing sent yet

      const assigned = page.waitForResponse((response) => response.url().endsWith(`/weighings/${w10.id}/assign-customer/`), { timeout: 30_000 })
      await goOnline(context, page)
      const response = await assigned
      expect(response.status()).toBe(200)
      expect(response.request().postDataJSON()).toEqual({ create_customer: { first_name: 'Rapida', last_name: 'Ufficio', quick_create: true } })
      expect(response.request().headers()['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/)
      await expect(modal).toHaveCount(0)

      const stored = await weighingById(admin.request, w10.id)
      expect(stored.customer).toBeTruthy()
      customerId = stored.customer.id
      expect(stored.customer.full_name).toBe('Rapida Ufficio')
      const customer = await (await admin.get(`/api/v1/customers/${customerId}/`)).json()
      expect(customer.data_quality.needs_correction).toBe(true)
    } finally {
      await context.setOffline(false)
      await resetWeighing(admin.request, w10.id)
      if (customerId) {
        const removed = await admin.delete(`/api/v1/customers/${customerId}/`)
        expect([204, 404]).toContain(removed.status())
      }
      await admin.dispose()
    }
  })

  test('C3/E5: l\'ufficio annulla la validazione entro 15 minuti; il mulettista non ha l\'annulla', async ({ page }) => {
    const admin = await apiAs('admin')
    const w11 = await weighingByRef(admin.request, 'e2e-W11')
    const w12 = await weighingByRef(admin.request, 'e2e-W12')
    try {
      await assignCustomer(admin.request, w11.id, (await customerByNumber(admin.request, 'C0042')).id)
      await assignCustomer(admin.request, w12.id, (await customerByNumber(admin.request, 'C0043')).id)

      await test.step('Office: validate, then undo from the header', async () => {
        await loginAs(page, 'office')
        await page.goto(WEIGHINGS_PAGE)
        const line = row(page, 'e2e-W11')
        const undo = page.locator('[data-test-subj="undo-button"]')
        await expect(undo).toBeDisabled()
        await line.locator('[data-test-subj="weighing-validate"]').click()
        await expect(line.locator('[data-test-subj="weighing-status"]')).toHaveText(/Validata|Validated/)
        await expect(undo).toBeEnabled()
        await expect(undo).toContainText(new RegExp(`(Annulla la validazione della pesata|Undo the validation of weighing) ${w11.id}`))
        const invalidated = page.waitForResponse((response) => response.url().endsWith(`/weighings/${w11.id}/invalidate/`))
        await undo.click()
        expect((await invalidated).status()).toBe(200)
        await expect(row(page, 'e2e-W11').locator('[data-test-subj="weighing-status"]')).toHaveText(/Da validare|To be validated|To validate/)
        expect((await weighingById(admin.request, w11.id)).is_validated).toBe(false)
      })

      await test.step('Forklift: validates, no undo (the invalidation is the office\'s)', async () => {
        await loginAs(page, 'forklift')
        await page.goto(WEIGHINGS_PAGE)
        const line = row(page, 'e2e-W12')
        await line.locator('[data-test-subj="weighing-validate"]').click()
        await expect(line.locator('[data-test-subj="weighing-status"]')).toHaveText(/Validata|Validated/)
        expect((await weighingById(admin.request, w12.id)).is_validated).toBe(true)
        await expect(page.locator('[data-test-subj="undo-button"]')).toBeDisabled()
        // and no "Undo validation" among the row's actions
        await expect(line.locator('[data-test-subj="weighing-invalidate"]')).toHaveCount(0)
      })
    } finally {
      await resetWeighing(admin.request, w11.id)
      await resetWeighing(admin.request, w12.id)
      await admin.dispose()
    }
  })

  test('E5: annulla della creazione e della validazione, verificati via API', async ({ page }) => {
    const created = []
    try {
      await loginAs(page, 'office')
      await page.goto(WEIGHINGS_PAGE)
      const flyout = await openManualWeighing(page)
      await pickCustomer(page, flyout, 'C0045')
      await flyout.locator('[data-test-subj="manual-weighing-gross"]').fill('275')
      const answered = manualPosts(page)
      await flyout.locator('[data-test-subj="manual-weighing-submit"]').click()
      const body = await (await answered).json()
      created.push(body.id)
      // the provenance flyout, then the receipt toast, come by themselves (F2, F4): out of the way
      await closeCreationFollowUps(page)
      const line = row(page, body.id)
      const undo = page.locator('[data-test-subj="undo-button"]')

      await line.locator('[data-test-subj="weighing-validate"]').click()
      await expect(line.locator('[data-test-subj="weighing-status"]')).toHaveText(/Validata|Validated/)
      // the last action is the validation: its undo invalidates, the weighing stays
      await expect(undo).toContainText(String(body.id))
      await undo.click()
      await expect(row(page, body.id).locator('[data-test-subj="weighing-status"]')).toHaveText(/Da validare|To be validated|To validate/)
      const stored = await weighingById(page.request, body.id)
      expect(stored).toMatchObject({ is_validated: false, validated_at: null })
      // nothing else to undo (an undo is consumed once)
      await expect(undo).toBeDisabled()
    } finally {
      const admin = await apiAs('admin')
      try {
        await deleteWeighings(admin.request, created)
      } finally {
        await admin.dispose()
      }
    }
  })

  test('la validazione di più pesate dice in quale partita le ha accodate l\'accodamento automatico', async ({ page }) => {
    // two deliveries of today of a customer of this test, validated together with the automatic enqueue on
    const client = api(page)
    const customer = await client.createCustomer('P23BV')
    const ids = []
    let ticketId = null
    try {
      for (const grossKg of ['300', '320']) {
        const created = await client.post('/weighings/manual/', { customer_id: customer.id, occurred_at: new Date().toISOString(), gross_kg: grossKg, movement_type: 1 })
        expect(created.status(), await created.text()).toBe(201)
        ids.push((await created.json()).id)
      }
      await withSetting(page.request, { auto_enqueue_validated_weighings: true, partita_join_mode: 'same_day' }, async () => {
        await page.goto(WEIGHINGS_PAGE)
        await page.locator('[data-test-subj="data-table-search"]').first().fill(customer.customer_number)
        for (const id of ids) await page.locator(`[data-test-subj="checkboxSelectRow-${id}"]`).check()
        await page.locator('[data-test-subj="weighings-bulk-validate"]').click()
        const toast = page.locator('[data-test-subj="toast"]').filter({ hasText: /Partita in coda|Batch in the queue/ })
        await expect(toast).toBeVisible()
        // read before the API calls: the toast closes after a few seconds
        const toastText = await toast.textContent()
        expect(toastText).toMatch(/Registro attività|Activity log/)
        // the same day's partita takes the second delivery: one partita, named once
        const [first, second] = await Promise.all(ids.map((id) => weighingById(page.request, id)))
        expect(first.queue_ticket_id).toBeTruthy()
        expect(second.queue_ticket_id).toBe(first.queue_ticket_id)
        ticketId = first.queue_ticket_id
        expect(toastText).toMatch(new RegExp(`(n\\. |#)${first.queue_ticket_number}(\\D|$)`))
      })
    } finally {
      if (ticketId && (await page.request.get(`/api/v1/queue-tickets/${ticketId}/`)).ok()) {
        expect((await client.post(`/queue-tickets/${ticketId}/remove/`, {})).ok()).toBeTruthy()
      }
      await deleteWeighings(page.request, ids)
    }
  })

  test('OPS-B: il DDT del cliente di una pesata validata resta visibile al mulettista, in sola lettura', async ({ page }) => {
    // the data through the API of the superuser's session; a customer of this test
    const client = api(page)
    const customer = await client.createCustomer('F2DDT')
    const weighing = await (await client.post('/weighings/manual/', {
      customer_id: customer.id, occurred_at: new Date(Date.now() - 86_400_000).toISOString(), gross_kg: '300', movement_type: 1,
    })).json()
    const documented = await client.put(`/weighings/${weighing.id}/customer-document/`, { number: 'DDT 7/2026', date: millDay(-1) },
      { headers: { 'If-Match': `"${weighing.version}"` } })
    expect(documented.status(), await documented.text()).toBe(200)
    expect((await client.post(`/weighings/${weighing.id}/validate/`)).ok()).toBeTruthy()

    await loginAs(page, 'forklift')
    await page.goto(WEIGHINGS_PAGE)
    await page.locator('[data-test-subj="data-table-search"]').first().fill(customer.customer_number)
    const line = page.locator(`[data-weighing-id="${weighing.id}"]`)
    await expect(line).toBeVisible()
    await line.locator('[data-test-subj="weighing-open-details"]').click()
    const detail = page.locator('[data-test-subj="weighing-detail-flyout"]')
    // validated: the forklift no longer changes it, so no action names it; the detail shows it
    expect((await weighingById(page.request, weighing.id)).customer_document_editable).toBe(false)
    await expect(detail.locator('[data-test-subj="weighing-detail-customer-document"]')).toContainText('DDT 7/2026')
    await expect(detail.locator('[data-test-subj="custdoc-open"]')).toHaveCount(0)
  })
})

test.describe("Pesate sul tablet dell'ufficio @tablet", () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true })

  test('@tablet Tara e Fonte partono nascoste: le azioni della riga non coprono mai lo stato', async ({ page }) => {
    await loginAs(page, 'office')
    await page.goto(WEIGHINGS_PAGE)
    await expect(page.locator('[data-test-subj="app-sidebar"]')).toBeVisible() // the office keeps its sidebar
    await expect(page.getByRole('columnheader', { name: /^(Stato|Status)/ })).toBeVisible()
    await expect(page.getByRole('columnheader', { name: /^(Tara|Tare)/ })).toHaveCount(0)
    await expect(page.getByRole('columnheader', { name: /^(Fonte|Source)/ })).toHaveCount(0)
    const cells = page.locator('[data-test-subj^="weighing-row-"]').first().locator(':scope > td, :scope > th')
    const count = await cells.count()
    const status = await cells.nth(count - 2).boundingBox()
    const actions = await cells.nth(count - 1).boundingBox()
    expect(status.x + status.width).toBeLessThanOrEqual(actions.x + 1)
  })
})
