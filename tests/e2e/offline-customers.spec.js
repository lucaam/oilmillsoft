const { test, expect, request } = require('@playwright/test')
const { ADMIN, SEED_USERS, apiLogin } = require('./authHelper')
const { SEED_PERSONAL_DATA, dumpIndexedDb, goOffline, goOnline } = require('./helpers/offline')
const { TEST_TAX_CODE, customerApi, form, formField, openEdit, reloadShowing, row, showRow, withCustomer } = require('./helpers/customers')
const { dismissToasts } = require('./helpers/lists')

// Customers offline (fase-2-ux-offline.md §3.1, §3.6, §3.8; I10 and I11 of §4.2). The
// automatic merge of an offline edit compares fingerprints of the starting values. The stack is
// plain HTTP (http://web-ui:5176), as production is: no secure context, no crypto.subtle, and
// the fingerprints come from the JavaScript SHA-256 of offline/fingerprint.js. The API calls of
// the test ("the other office") go to the stack directly.
// the offline steps wait for the outbox and the server (polls of 15-20 s each): more than the
// default 30 s per test when the whole suite loads the machine
test.describe.configure({ timeout: 90_000 })

const STACK = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:5176'
const stackUrl = new URL(STACK)
const LOCAL = ['localhost', '127.0.0.1'].includes(stackUrl.hostname)
test.use({ storageState: { cookies: [], origins: [] } })

// API contexts of their own: the other offices, with their own sessions
async function apiContext(user) {
  const context = await request.newContext({ baseURL: STACK, storageState: { cookies: [], origins: [] } })
  await apiLogin(context, user.username, user.password)
  return context
}

// the login form (the session of the setup project belongs to the stack's host name)
async function uiLogin(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.locator('input[name="username"]').fill(ADMIN.username)
  await page.locator('input[name="password"]').fill(ADMIN.password)
  await page.locator('button[type="submit"]').click()
  await expect(page.locator('input[name="username"]')).toHaveCount(0)
}

const VALID = { tax_code: TEST_TAX_CODE, phone: '0801234567' }
const outboxOf = (dump) => dump.outbox || []

test.describe('Clienti offline', () => {
  let admin
  let office
  test.beforeEach(async ({ page }) => {
    admin = await apiContext(ADMIN)
    office = await apiContext(SEED_USERS.office)
    await uiLogin(page)
    await page.goto('/customers')
    await expect(row(page, 'C0001')).toBeVisible()
    // the E2E stack is plain HTTP, as production: what runs here is the JavaScript SHA-256
    if (!LOCAL) expect(await page.evaluate(() => window.isSecureContext || Boolean(window.crypto?.subtle))).toBe(false)
  })

  test.afterEach(async () => {
    await admin?.dispose()
    await office?.dispose()
  })

  test('I10: modifica offline; il server cambia un altro campo, poi lo stesso: prima fusione automatica, poi dialog per campo', async ({ page, context }) => {
    await withCustomer(admin, 'C0050', VALID, async (customer) => {
      await reloadShowing(page, 'C0050') // loaded before the network goes
      const api = customerApi(admin)
      try {
        await test.step('Offline the edit waits on the device: the changed field only, fingerprints, no name', async () => {
          await goOffline(context, page)
          await openEdit(page, 'C0050')
          await expect(page.locator('[data-test-subj="customer-form-offline"]')).toBeVisible()
          await formField(page, 'mobile').fill('+393335550001')
          await page.locator('[data-test-subj="customer-form-save"]').click()
          await expect(form(page)).toHaveCount(0)
          const pending = row(page, 'C0050')
          await expect(pending.locator('[data-test-subj="row-sync-pending"]')).toBeVisible()
          await expect(pending).toContainText('+393335550001')
          await expect(pending.locator('[data-test-subj="customer-delete"]')).toHaveAttribute('aria-disabled', 'true')

          const [item] = outboxOf(await dumpIndexedDb(page)).filter((entry) => entry.type === 'customer.update')
          expect(item.request).toMatchObject({ method: 'PATCH', path: `/customers/${customer.id}/`, body: { mobile: '+393335550001' } })
          expect(Object.keys(item.request.body)).toEqual(['mobile'])
          expect(item.baseFingerprints?.mobile?.h).toMatch(/^[0-9a-f]{16}$/)
          expect(item.label.params.customer).toBe('C0050')
          expect(JSON.stringify(item)).not.toMatch(/Cliente E2E 50|0801234567/)
          expect(JSON.stringify(item)).not.toContain(TEST_TAX_CODE)
        })

        await test.step('Meanwhile another office changes the phone; back online the two merge by themselves', async () => {
          await customerApi(office).patch(customer.id, { phone: '0807770050' })
          await goOnline(context, page)
          await expect.poll(async () => api.get(customer.id), { timeout: 20_000 }).toMatchObject({ mobile: '+393335550001', phone: '0807770050' })
          await expect(row(page, 'C0050').locator('[data-test-subj="row-sync-pending"]')).toHaveCount(0)
          await expect(page.locator('[data-test-subj="conflict-modal"]')).toHaveCount(0)
          await expect(row(page, 'C0050').locator('[data-test-subj="row-sync-conflict"]')).toHaveCount(0)
        })

        await test.step('Offline again; this time the other office changes the mobile too: the dialog asks', async () => {
          await reloadShowing(page, 'C0050')
          await expect(row(page, 'C0050')).toContainText('+393335550001')
          await goOffline(context, page)
          await openEdit(page, 'C0050')
          await formField(page, 'mobile').fill('+393335550002')
          await page.locator('[data-test-subj="customer-form-save"]').click()
          await expect(row(page, 'C0050').locator('[data-test-subj="row-sync-pending"]')).toBeVisible()
          await customerApi(office).patch(customer.id, { mobile: '+393335550003' })

          await goOnline(context, page)
          const conflicted = row(page, 'C0050')
          await expect(conflicted.locator('[data-test-subj="row-sync-conflict"]')).toBeVisible({ timeout: 20_000 })
          await expect(page.locator('[data-test-subj="sync-indicator"]')).toContainText(/da risolvere|to resolve/i)
          // nothing was overwritten: the server keeps the other office's value until I choose
          expect((await api.get(customer.id)).mobile).toBe('+393335550003')

          // the toasts of the offline save and of the other office's change cover the row's
          // last columns, where "Risolvi" is
          await dismissToasts(page)
          await conflicted.locator('[data-test-subj="customer-resolve"]').click()
          const modal = page.locator('[data-test-subj="conflict-modal"]')
          await expect(modal.locator('[data-test-subj="conflict-fields"] tbody tr')).toHaveCount(1)
          await expect(modal).toContainText('+393335550002')
          await expect(modal).toContainText('+393335550003')
          await modal.locator('[data-test-subj="conflict-field-mobile-mine"] input').check()
          await modal.locator('[data-test-subj="conflict-confirm"]').click()
          await expect(modal).toHaveCount(0)
          await expect.poll(async () => (await api.get(customer.id)).mobile, { timeout: 15_000 }).toBe('+393335550002')
          await expect(row(page, 'C0050').locator('[data-test-subj="row-sync-conflict"]')).toHaveCount(0)
        })
      } finally {
        await context.setOffline(false)
      }
    }, ['mobile'])
  })

  test('I11: un nuovo cliente offline è creato una sola volta al ritorno della rete e poi sul dispositivo non resta nessun dato personale', async ({ page, context }) => {
    const suffix = Date.now().toString().slice(-6)
    const firstName = `Offline${suffix}`
    const phone = `02${suffix}1`
    const api = customerApi(admin)
    try {
      await test.step('Offline: saved on this device, a provisional row without a number', async () => {
        await expect(row(page, 'C0001')).toBeVisible() // the list is loaded before the network goes
        await goOffline(context, page)
        await page.locator('[data-test-subj="customers-new"]').click()
        await expect(page.locator('[data-test-subj="customer-form-offline"]')).toBeVisible()
        await formField(page, 'last_name').fill('Rete')
        await formField(page, 'first_name').fill(firstName)
        await formField(page, 'tax_code').fill(TEST_TAX_CODE)
        await formField(page, 'phone').fill(phone)
        await formField(page, 'street_name').fill('Garibaldi')
        await formField(page, 'street_number').fill('7')
        await page.locator('[data-test-subj="customer-form-save"]').click()
        await expect(form(page)).toHaveCount(0)
        const provisional = page.locator('[data-test-subj="customer-row-provisional"]')
        await expect(provisional).toContainText(firstName)
        await expect(provisional.locator('[data-test-subj="row-sync-pending"]')).toBeVisible()
        await expect(provisional).toContainText(/numero alla sincronizzazione|number at sync/)

        const [item] = outboxOf(await dumpIndexedDb(page)).filter((entry) => entry.type === 'customer.create')
        // only the filled fields, until they are sent (24 h at most)
        expect(item.request.body).toMatchObject({ first_name: firstName, last_name: 'Rete', tax_code: TEST_TAX_CODE, phone })
        expect(item.request.body).not.toHaveProperty('email')
        expect(item.request.body).not.toHaveProperty('mobile')
        expect(item.expiresAt - item.createdAt).toBeLessThanOrEqual(24 * 60 * 60 * 1000)
        expect(JSON.stringify(item.label)).not.toContain(firstName)
      })

      await test.step('Online: created once, then nothing personal stays in IndexedDB', async () => {
        await goOnline(context, page)
        await expect.poll(async () => (await api.named(firstName)).length, { timeout: 20_000 }).toBe(1)
        const [customer] = await api.named(firstName)
        await expect(page.locator('[data-test-subj="customer-row-provisional"]')).toHaveCount(0)
        await expect(await showRow(page, customer.customer_number)).toContainText(firstName)

        // the body goes with the answer; the index of the customers (ids and numbers) is saved
        // again with the reload of the list that follows it
        await expect.poll(async () => {
          const text = JSON.stringify(await dumpIndexedDb(page))
          return !text.includes(firstName) && text.includes(customer.customer_number)
        }, { timeout: 10_000 }).toBe(true)
        const dump = JSON.stringify(await dumpIndexedDb(page))
        expect(dump).not.toContain(TEST_TAX_CODE)
        expect(dump).not.toContain(phone)
        expect(dump).not.toMatch(SEED_PERSONAL_DATA)

        await reloadShowing(page, customer.customer_number)
        expect(await api.named(firstName)).toHaveLength(1)
      })
    } finally {
      await context.setOffline(false)
      for (const leftover of await api.named(firstName)) await api.remove(leftover.id)
    }
  })
})
