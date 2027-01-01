const { test, expect } = require('@playwright/test')
const { apiAs, login } = require('./authHelper')
const { dumpIndexedDb, goOffline, goOnline } = require('./helpers/offline')
const { TEST_TAX_CODE, customerApi, form, formField, openEdit, recordWrites, reloadShowing, row, showRow, withCustomer } = require('./helpers/customers')
const { creditsApi } = require('./helpers/credits')
const { api } = require('./helpers/api')
const { pickCustomer, weighingById } = require('./helpers/weighings')

// Editing a customer (fase-2-ux-offline.md §4.2): F2 from the flyout and from a cell, with the
// rules checked before any request; E6 the undo of both; F4 a change made meanwhile by another
// office: on the same field the per-field dialog, on another field the automatic merge. The
// seed's C0046-C0049 are this spec's (restored in `finally`).

// a filler of the seed has no tax code nor phone: the form asks for both before saving
const VALID = { tax_code: TEST_TAX_CODE, phone: '0801234567' }
const undoButton = (page) => page.locator('[data-test-subj="undo-button"]')
const customerPatch = (id) => (response) => response.request().method() === 'PATCH' && response.url().endsWith(`/api/v1/customers/${id}/`)

test.describe('Modifica dei clienti', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await page.goto('/customers')
    await expect(row(page, 'C0001')).toBeVisible()
  })

  test('F2 E6: dal form si salvano solo i campi cambiati con If-Match; CF di 15 caratteri e telefono di 5 cifre non partono; l\'annulla ripristina', async ({ page }) => {
    await withCustomer(page.request, 'C0046', VALID, async (customer) => {
      await reloadShowing(page, 'C0046')
      const api = customerApi(page.request)

      await test.step('Wrong values: the errors are shown and no request leaves the page', async () => {
        const writes = recordWrites(page)
        await openEdit(page, 'C0046')
        await formField(page, 'tax_code').fill(TEST_TAX_CODE.slice(0, 15))
        await formField(page, 'phone').fill('12345')
        await page.locator('[data-test-subj="customer-form-save"]').click()
        const error = page.locator('[data-test-subj="customer-form-error"]')
        await expect(error).toBeVisible()
        await expect(error).toContainText(/16 caratteri|16 characters/)
        await expect(error).toContainText(/8-15/)
        await expect(form(page)).toBeVisible()
        expect(writes).toEqual([])
        await page.locator('[data-test-subj="customer-form-cancel"]').click()
        await expect(form(page)).toHaveCount(0)
      })

      await test.step('A valid edit: one PATCH with the changed fields and If-Match, kept after a reload', async () => {
        await openEdit(page, 'C0046')
        await formField(page, 'mobile').fill('+393331110046')
        await formField(page, 'email').fill('c0046@example.com')
        const saved = page.waitForResponse(customerPatch(customer.id))
        await page.locator('[data-test-subj="customer-form-save"]').click()
        const response = await saved
        expect(response.status()).toBe(200)
        expect(response.request().headers()['if-match']).toBe(`"${customer.version}"`)
        expect(response.request().postDataJSON()).toEqual({ mobile: '+393331110046', email: 'c0046@example.com' })
        await expect(form(page)).toHaveCount(0)
        await reloadShowing(page, 'C0046')
        await expect(row(page, 'C0046')).toContainText('+393331110046')
        expect(await api.get(customer.id)).toMatchObject({ mobile: '+393331110046', email: 'c0046@example.com', phone: VALID.phone })
      })

      await test.step('E6: the undo of the header puts back the values before the edit', async () => {
        await openEdit(page, 'C0046')
        await formField(page, 'mobile').fill('+393332220046')
        await page.locator('[data-test-subj="customer-form-save"]').click()
        await expect(form(page)).toHaveCount(0)
        await expect(undoButton(page)).toContainText('C0046')
        const undone = page.waitForResponse(customerPatch(customer.id))
        await undoButton(page).click()
        expect((await undone).ok()).toBeTruthy()
        await expect.poll(async () => (await api.get(customer.id)).mobile).toBe('+393331110046')
        // the undo reloads the page: the row is searched again
        await expect(await showRow(page, 'C0046')).toContainText('+393331110046')
      })
    }, ['mobile', 'email'])
  })

  test('F2 E6: in una cella (desktop) si salva il cellulare; un\'email sbagliata resta da correggere senza PATCH; l\'annulla ripristina', async ({ page }) => {
    await withCustomer(page.request, 'C0047', {}, async (customer) => {
      const api = customerApi(page.request)
      const cells = await showRow(page, 'C0047')
      const office = await apiAs('office')
      try {
        await test.step('The mobile of the cell, with If-Match', async () => {
          await cells.locator('[data-test-subj="customer-inline-mobile"]').click()
          await cells.locator('[data-test-subj="customer-inline-input-mobile"]').fill('+393337654321')
          const saved = page.waitForResponse(customerPatch(customer.id))
          await cells.locator('[data-test-subj="customer-inline-save"]').click()
          const response = await saved
          expect(response.request().headers()['if-match']).toBe(`"${customer.version}"`)
          expect(response.request().postDataJSON()).toEqual({ mobile: '+393337654321' })
          await expect(page.locator('[data-test-subj="toast"]').last()).toContainText(/Cliente aggiornato|Customer updated/)
          await reloadShowing(page, 'C0047')
          await expect(row(page, 'C0047').locator('[data-test-subj="customer-inline-mobile"]')).toContainText('+393337654321')
        })

        await test.step('A wrong e-mail stays open with the reason, and nothing is sent', async () => {
          const writes = recordWrites(page)
          await cells.locator('[data-test-subj="customer-inline-email"]').click()
          await cells.locator('[data-test-subj="customer-inline-input-email"]').fill('non-una-email')
          await cells.locator('[data-test-subj="customer-inline-save"]').click()
          await expect(cells.locator('[data-test-subj="customer-inline-error"]')).toContainText(/Email non valida|Invalid email/)
          await expect(cells.locator('[data-test-subj="customer-inline-input-email"]')).toBeVisible()
          expect(writes).toEqual([])
          await cells.locator('[data-test-subj="customer-inline-cancel"]').click()
          await expect(cells.locator('[data-test-subj="customer-inline-input-email"]')).toHaveCount(0)
        })

        await test.step('E6: the undo puts the mobile back', async () => {
          await cells.locator('[data-test-subj="customer-inline-mobile"]').click()
          await cells.locator('[data-test-subj="customer-inline-input-mobile"]').fill('+393330000047')
          await cells.locator('[data-test-subj="customer-inline-save"]').click()
          await expect(cells.locator('[data-test-subj="customer-inline-mobile"]')).toContainText('+393330000047')
          await undoButton(page).click()
          await expect.poll(async () => (await api.get(customer.id)).mobile).toBe('+393337654321')
          // the page reloads once the browser has the undo's answer (its toast), which can come after
          // the server's change: searching before would be wiped by the reload
          await expect(page.locator('[data-test-subj="toast"]').filter({ hasText: /Azione annullata|Action undone/ })).toBeVisible()
          await showRow(page, 'C0047')
        })

        await test.step('Another office changes the mobile: the cell follows without a reload', async () => {
          await office.patch(`/api/v1/customers/${customer.id}/`, { mobile: '+393339998877' })
          await expect(cells.locator('[data-test-subj="customer-inline-mobile"]')).toContainText('+393339998877', { timeout: 10_000 })
        })
      } finally {
        await office.dispose()
      }
    }, ['mobile', 'email'])
  })

  test('F4: un altro ufficio cambia lo stesso campo mentre il form è aperto: 412, dialog per campo, vince la scelta', async ({ page }) => {
    await withCustomer(page.request, 'C0048', VALID, async (customer) => {
      await reloadShowing(page, 'C0048')
      const office = await apiAs('office')
      try {
        await openEdit(page, 'C0048')
        const meanwhile = await office.patch(`/api/v1/customers/${customer.id}/`, { mobile: '+393330000048' })
        expect(meanwhile.ok()).toBeTruthy()

        await formField(page, 'mobile').fill('+393331110048')
        const refused = page.waitForResponse((response) => customerPatch(customer.id)(response) && response.status() === 412)
        await page.locator('[data-test-subj="customer-form-save"]').click()
        expect((await refused).request().headers()['if-match']).toBe(`"${customer.version}"`)

        const modal = page.locator('[data-test-subj="conflict-modal"]')
        await expect(modal.locator('[data-test-subj="conflict-fields"]')).toBeVisible()
        await expect(modal.locator('[data-test-subj="conflict-fields"] tbody tr')).toHaveCount(1)
        await expect(modal).toContainText('+393331110048')
        await expect(modal).toContainText('+393330000048')
        await expect(form(page)).toHaveCount(0)
        await modal.locator('[data-test-subj="conflict-field-mobile-mine"] input').check()
        const applied = page.waitForResponse((response) => customerPatch(customer.id)(response) && response.status() === 200)
        await modal.locator('[data-test-subj="conflict-confirm"]').click()
        const response = await applied
        expect(response.request().postDataJSON()).toEqual({ mobile: '+393331110048' })
        await expect(modal).toHaveCount(0)
        await expect.poll(async () => (await customerApi(page.request).get(customer.id)).mobile).toBe('+393331110048')
        await expect(row(page, 'C0048')).toContainText('+393331110048')
      } finally {
        await office.dispose()
      }
    }, ['mobile'])
  })

  test('F4: un altro ufficio cambia un altro campo: fusione automatica, senza dialog, e restano entrambe le modifiche', async ({ page }) => {
    await withCustomer(page.request, 'C0049', VALID, async (customer) => {
      await reloadShowing(page, 'C0049')
      const office = await apiAs('office')
      const writes = recordWrites(page)
      try {
        await openEdit(page, 'C0049')
        expect((await office.patch(`/api/v1/customers/${customer.id}/`, { phone: '0809990049' })).ok()).toBeTruthy()

        await formField(page, 'email').fill('c0049@example.com')
        const merged = page.waitForResponse((response) => customerPatch(customer.id)(response) && response.status() === 200)
        await page.locator('[data-test-subj="customer-form-save"]').click()
        const response = await merged
        expect(response.request().headers()['if-match']).toBe(`"${customer.version + 1}"`)
        expect(response.request().postDataJSON()).toEqual({ email: 'c0049@example.com' })
        await expect(form(page)).toHaveCount(0)
        await expect(page.locator('[data-test-subj="conflict-modal"]')).toHaveCount(0)
        expect(writes.filter((write) => write.method === 'PATCH').map((write) => write.headers['if-match'])).toEqual([`"${customer.version}"`, `"${customer.version + 1}"`])
        expect(await customerApi(page.request).get(customer.id)).toMatchObject({ email: 'c0049@example.com', phone: '0809990049' })
      } finally {
        await office.dispose()
      }
    }, ['email'])
  })

  test('I10 senza HTTPS: offline le impronte ci sono anche senza crypto.subtle, quindi un campo diverso si fonde da solo e nulla si perde', async ({ page, context }) => {
    // plain HTTP (production) or a secure context alike: the fingerprints come from
    // crypto.subtle or from the JavaScript SHA-256, with the same result
    await withCustomer(page.request, 'C0049', VALID, async (customer) => {
      await reloadShowing(page, 'C0049')
      const office = await apiAs('office')
      try {
        await goOffline(context, page)
        await openEdit(page, 'C0049')
        await formField(page, 'email').fill('offline49@example.com')
        await page.locator('[data-test-subj="customer-form-save"]').click()
        await expect(form(page)).toHaveCount(0)
        await expect(row(page, 'C0049').locator('[data-test-subj="row-sync-pending"]')).toBeVisible()

        // the edit kept a fingerprint of the starting e-mail, never the e-mail itself
        const stored = ((await dumpIndexedDb(page)).outbox || []).filter((item) => item.type === 'customer.update').map((item) => item.baseFingerprints)
        expect(stored).toHaveLength(1)
        expect(stored[0]?.email?.h).toMatch(/^[0-9a-f]{16}$/)

        expect((await office.patch(`/api/v1/customers/${customer.id}/`, { phone: '0801110049' })).ok()).toBeTruthy()
        await goOnline(context, page)
        // the server changed another field: merged by itself, no dialog
        await expect.poll(async () => customerApi(page.request).get(customer.id), { timeout: 20_000 })
          .toMatchObject({ email: 'offline49@example.com', phone: '0801110049' })
        await expect(row(page, 'C0049').locator('[data-test-subj="row-sync-pending"]')).toHaveCount(0, { timeout: 15_000 })
        await expect(row(page, 'C0049').locator('[data-test-subj="row-sync-conflict"]')).toHaveCount(0)
        await expect(page.locator('[data-test-subj="conflict-modal"]')).toHaveCount(0)
      } finally {
        await context.setOffline(false)
        await office.dispose()
      }
    }, ['email'])
  })

  test('TRADE: la casella «Operatore dell\'olio» si salva da sola, come campo cambiato', async ({ page }) => {
    // a customer of its own: the seed's are the other tests'
    const customer = await api(page).createCustomer('F2OPR', VALID)
    expect(customer.is_oil_operator).toBe(false)
    await openEdit(page, customer.customer_number)
    const box = formField(page, 'is_oil_operator')
    await expect(box).not.toBeChecked()
    await box.check()
    const saved = page.waitForResponse(customerPatch(customer.id))
    await page.locator('[data-test-subj="customer-form-save"]').click()
    const response = await saved
    expect(response.status(), await response.text()).toBe(200)
    expect(response.request().postDataJSON()).toEqual({ is_oil_operator: true })
    await expect(form(page)).toHaveCount(0)
    expect(await customerApi(page.request).get(customer.id)).toMatchObject({ is_oil_operator: true })
    // Reload so the list fetches the freshly-saved row from the server before reopening the form;
    // without the reload, the form can open from the list's cached pre-save row (race with WS update).
    await page.reload()
    await openEdit(page, customer.customer_number)
    await expect(formField(page, 'is_oil_operator')).toBeChecked()
  })

  test('OPS-B: un amministratore unisce un doppione; un incasso registrato intanto blocca l\'unione e la UI dice cosa la blocca', async ({ page }) => {
    // the customers of this test, made through the API (the session is the seeded superuser's)
    const f2 = api(page)
    const kept = await f2.createCustomer('F2MRG', VALID)
    const duplicate = await f2.createCustomer('F2MRG', VALID)
    const weighing = await f2.createValidatedWeighing({ customer: duplicate, grossKg: 180 })
    const merge = (id) => (response) => response.request().method() === 'POST' && response.url().endsWith(`/api/v1/customers/${id}/merge/`)
    const modal = page.locator('[data-test-subj="customer-merge-modal"]')
    const confirm = modal.locator('[data-test-subj="customer-merge-confirm"]')

    // the merge is offered in the form of the customer kept, and picks the duplicate there
    async function openMerge(number) {
      await openEdit(page, kept.customer_number)
      await page.locator('[data-test-subj="customer-form-merge-open"]').click()
      await expect(modal).toBeVisible()
      const preview = page.waitForResponse((response) => merge(kept.id)(response) && response.request().postDataJSON()?.dry_run === true)
      await pickCustomer(page, modal, number, { picker: 'customer-merge-duplicate' })
      expect((await preview).status()).toBe(200)
      await expect(modal.locator('[data-test-subj="customer-merge-preview"]')).toBeVisible()
    }

    await test.step('The duplicate\'s weighing moves to the customer kept, and the duplicate is gone', async () => {
      await openMerge(duplicate.customer_number)
      // every credit of the duplicate moves, the closed ones too
      await expect(modal).toContainText(/tutti i crediti|all its credits/)
      await expect(modal.locator('[data-test-subj="customer-merge-preview"]')).toContainText(/1 pesata|1 weighing/)
      await expect(modal.locator('[data-test-subj="customer-merge-blockers"]')).toHaveCount(0)
      const merged = page.waitForResponse((response) => merge(kept.id)(response) && !response.request().postDataJSON()?.dry_run)
      await confirm.click()
      const answer = await merged
      expect(answer.status(), await answer.text()).toBe(200)
      expect(answer.request().postDataJSON()).toEqual({ duplicate_id: duplicate.id })
      expect(await answer.json()).toMatchObject({ merged_customer_id: duplicate.id, moved: { weighings: 1 }, blockers: [] })
      await expect(page.locator('[data-test-subj="toast"]').filter({ hasText: duplicate.customer_number })).toBeVisible()
      await expect(modal).toHaveCount(0)
      await expect(form(page)).toHaveCount(0)
      expect((await page.request.get(`/api/v1/customers/${duplicate.id}/`)).status()).toBe(404)
      expect((await weighingById(page.request, weighing.id)).customer).toMatchObject({ id: kept.id })
      await page.locator('[data-test-subj="data-table-search"]').fill(duplicate.customer_number)
      await expect(row(page, duplicate.customer_number)).toHaveCount(0)
    })

    await test.step('409 merge_blocked: a payment recorded after the check blocks the merge, and the blockers are named', async () => {
      const late = await f2.createCustomer('F2MRG', VALID)
      await openMerge(late.customer_number)
      await expect(modal.locator('[data-test-subj="customer-merge-blockers"]')).toHaveCount(0)
      await expect(confirm).toBeEnabled()
      // meanwhile another office records a payment of the duplicate, with its commercial document
      await creditsApi(page).pay(late, '10.00', { method: 'cash' })
      const refused = page.waitForResponse((response) => merge(kept.id)(response) && !response.request().postDataJSON()?.dry_run)
      await confirm.click()
      const answer = await refused
      expect(answer.status(), await answer.text()).toBe(409)
      const body = await answer.json()
      expect(body.code).toBe('merge_blocked')
      expect(body.blockers).toEqual(expect.arrayContaining(['payments', 'fiscal_documents']))
      const blockers = modal.locator('[data-test-subj="customer-merge-blockers"]')
      await expect(blockers).toContainText(/incassi|payments/)
      await expect(blockers).toContainText(/documenti fiscali|fiscal documents/)
      await expect(modal.locator('[data-test-subj="customer-merge-error"]')).toBeVisible()
      await expect(confirm).toBeDisabled()
      expect((await page.request.get(`/api/v1/customers/${late.id}/`)).status()).toBe(200)
    })
  })
})
