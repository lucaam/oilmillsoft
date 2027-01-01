const { test, expect, request: playwrightRequest } = require('@playwright/test')
const { ADMIN, SEED_USERS, apiLogin, login, loginAs } = require('./authHelper')
const { api } = require('./helpers/api')

// Staff notifications: the office's notifications, the morning counts in the notification panel,
// the `notifications` rules and the manual payment summary. Customers are F2NOTnn (created here);
// the policy and the preferences changed here are restored after each test. No message ever
// leaves: the E2E stack has no channel configured.

test.describe.configure({ timeout: 90_000 })

const EMPTY_STORAGE = { cookies: [], origins: [] }
const CREDITS_LABEL = /^(Crediti scaduti|Overdue credits)$/
const CORRECTIONS_LABEL = /^(Correzioni da confermare|Corrections to confirm)$/
const OFFICE_TYPES = ['credit.overdue', 'oil_correction.requested']

// An API session of a seeded user in a context of its own (another device).
async function sessionOf(username, password) {
  const context = await playwrightRequest.newContext({ storageState: EMPTY_STORAGE })
  await apiLogin(context, username, password)
  return { client: api(context), dispose: () => context.dispose() }
}

test.describe("Notifiche all'ufficio e riepiloghi di pagamento", () => {
  test("NOT-3: l'ufficio sceglie i crediti scaduti e le correzioni da confermare; il tablet non li vede", async ({ page }) => {
    await loginAs(page, 'office')
    const f2 = api(page)
    const before = (await f2.getJson('/me/')).notification_preferences
    try {
      await page.goto('/settings')
      const overdue = page.locator('[data-test-subj="settings-notify-credit.overdue"]')
      const corrections = page.locator('[data-test-subj="settings-notify-oil_correction.requested"]')
      await expect(overdue).toBeVisible()
      await expect(corrections).toBeVisible()
      await expect(overdue).toHaveAccessibleName(CREDITS_LABEL)
      await expect(corrections).toHaveAccessibleName(CORRECTIONS_LABEL)

      // the office types survive the save (PATCH /me/ used to drop them)
      const wanted = !before.includes('credit.overdue')
      if ((await overdue.isChecked()) !== wanted) await overdue.click()
      await expect(overdue).toBeChecked({ checked: wanted })
      const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith('/api/v1/me/'))
      await page.locator('[data-test-subj="settings-prefs-save"]').click()
      const body = await (await saved).json()
      expect(body.notification_preferences.includes('credit.overdue')).toBe(wanted)
      await page.reload()
      await expect(page.locator('[data-test-subj="settings-notify-credit.overdue"]')).toBeChecked({ checked: wanted })
    } finally {
      expect((await f2.patch('/me/', { notification_preferences: before })).ok(), 'restore the preferences').toBeTruthy()
    }

    await loginAs(page, 'tablet')
    await page.goto('/settings')
    await expect(page.locator('[data-test-subj="settings-notify-weighing.created"]')).toBeVisible()
    await expect(page.locator('[data-test-subj="settings-notify-credit.overdue"]')).toHaveCount(0)
    await expect(page.locator('[data-test-subj="settings-notify-oil_correction.requested"]')).toHaveCount(0)
  })

  test("l'amministratore cambia l'intervallo tra due riepiloghi nelle regole delle notifiche", async ({ page }) => {
    await loginAs(page, 'admin')
    const f2 = api(page)
    const stored = await f2.getJson('/admin-policy/notifications/')
    const next = stored.reminder_min_interval_days === 10 ? 11 : 10
    try {
      await page.goto('/admin_policies')
      await page.locator('[data-test-subj="admin-policies-tab-notifications"]').click()
      const panel = page.locator('[data-test-subj="admin-policies-panel-notifications"]')
      const interval = panel.locator('[data-test-subj="policy-notify-interval"]')
      await expect(interval).toHaveValue(String(stored.reminder_min_interval_days))
      await expect(panel.locator('[data-test-subj="policy-notify-consent"]')).toBeChecked({ checked: stored.reminder_requires_consent })
      await expect(panel.locator('[data-test-subj="policy-notify-save"]')).toBeDisabled()

      await interval.fill('0')
      await expect(panel.locator('[data-test-subj="policy-notify-save"]')).toBeDisabled()
      await interval.fill(String(next))
      const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith('/admin-policy/notifications/'))
      await panel.locator('[data-test-subj="policy-notify-save"]').click()
      expect((await saved).status()).toBe(200)
      // the confirmation is a toast
      await expect(page.locator('[data-test-subj="policy-notify-saved"]')).toContainText(/Regole delle notifiche salvate|Notification rules saved/)

      await page.reload()
      await page.locator('[data-test-subj="admin-policies-tab-notifications"]').click()
      await expect(page.locator('[data-test-subj="policy-notify-interval"]')).toHaveValue(String(next))
      await expect(page.locator('[data-test-subj="policy-notify-updated"]')).toContainText(SEED_USERS.admin.username)
    } finally {
      const restored = await f2.patch('/admin-policy/notifications/', { reminder_min_interval_days: stored.reminder_min_interval_days })
      expect(restored.ok(), 'restore the policy').toBeTruthy()
    }
  })

  test("NOT-4: il pannello delle notifiche mostra all'ufficio i conteggi da guardare, il tablet non li vede", async ({ page }) => {
    await loginAs(page, 'office')
    const f2 = api(page)
    // Shape check: the keys never change at midnight, so a pre-load read is fine here.
    const shape = await f2.getJson('/staff-alerts/summary/')
    expect(Object.keys(shape).sort()).toEqual(['haccp_documents', 'locked_links', 'open_items', 'overdue_credits', 'pending_corrections', 'sian_due'])

    await page.goto('/dashboard')
    // Capture the panel's own load before clicking: the response body IS what the badges will display,
    // so both the expected values and the assertions read exactly the same server response.
    const loaded = page.waitForResponse((r) => r.url().endsWith('/api/v1/staff-alerts/summary/'))
    await page.locator('[data-test-subj="shell-notifications"]').click()
    const summary = await (await loaded).json()
    const header = page.locator('[data-test-subj="staff-alert-summary"]')
    await expect(header).toHaveAttribute('data-state', 'ok')
    const openItems = header.locator('[data-test-subj="staff-alert-count-open_items"]')
    await expect(openItems).toHaveAttribute('data-count', String(summary.open_items))
    await expect(header.locator('[data-test-subj="staff-alert-count-overdue_credits"]')).toHaveAttribute('data-count', String(summary.overdue_credits))
    await expect(header.locator('[data-test-subj="staff-alert-count-pending_corrections"]')).toHaveAttribute('data-count', String(summary.pending_corrections))
    await expect(header.locator('[data-test-subj="staff-alert-count-sian_due"]')).toHaveAttribute('data-count', String(summary.sian_due))
    // receipt links locked by wrong attempts
    await expect(header.locator('[data-test-subj="staff-alert-count-locked_links"]')).toHaveAttribute('data-count', String(summary.locked_links))
    // HACCP documents expired or expiring
    await expect(header.locator('[data-test-subj="staff-alert-count-haccp_documents"]')).toHaveAttribute('data-count', String(summary.haccp_documents))

    await loginAs(page, 'tablet')
    await page.goto('/queue')
    await page.locator('[data-test-subj="shell-notifications"]').click()
    await expect(page.locator('#notifications-panel-title')).toBeVisible()
    await expect(page.locator('[data-test-subj="staff-alert-summary"]')).toHaveCount(0)
    expect((await api(page).get('/staff-alerts/summary/')).status()).toBe(403)
  })

  test('NOT-4: dopo un incasso senza documento il pannello conta un punto aperto in più', async ({ page }) => {
    await loginAs(page, 'office')
    const f2 = api(page)
    const customer = await f2.createCustomer('F2NOT')
    const summary = await f2.getJson('/staff-alerts/summary/')
    await page.goto('/dashboard')
    await page.locator('[data-test-subj="shell-notifications"]').click()
    const openItems = page.locator('[data-test-subj="staff-alert-count-open_items"]')
    await expect(openItems).toHaveAttribute('data-count', String(summary.open_items))

    const recorded = await f2.post('/payments/', {
      customer_id: customer.id,
      received_on: new Date().toISOString().slice(0, 10),
      amount: '27.00',
      method: 'cash',
      document_pending_reason: 'Scontrino da emettere a fine giornata',
    })
    expect(recorded.ok(),`record the payment: HTTP ${recorded.status()} ${await recorded.text()}`).toBeTruthy()
    // the office event (payment., reconciliation.) makes the open panel read the counts again
    await expect(openItems).toHaveAttribute('data-count', String(summary.open_items + 1))
    await openItems.click()
    await expect(page).toHaveURL(/\/reconciliation\?tab=items$/)
  })

  test("NOT-2: il superuser riceve \"Correzione olio da confermare\" quando l'amministratore chiede una correzione oltre la soglia", async ({ page }) => {
    await login(page, ADMIN.username, ADMIN.password)
    const superuser = api(page)
    const before = (await superuser.getJson('/me/')).notification_preferences
    const requester = await sessionOf(SEED_USERS.admin.username, SEED_USERS.admin.password)
    let correctionId = null
    try {
      expect((await superuser.patch('/me/', { notification_preferences: [...new Set([...before, ...OFFICE_TYPES])] })).ok()).toBeTruthy()
      const customer = await requester.client.createCustomer('F2NOT')
      const ticket = await requester.client.createCompletedPartita({ customerNumber: customer.customer_number, grossKg: 275, oilLiters: '41.25' })
      const batchId = ticket.batch?.id
      expect(batchId, 'the completed partita has its milling').toBeTruthy()

      await page.goto('/dashboard')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      // 41.25 L to 39.80 L: 3.5 %, above the default four-eyes threshold (2 %)
      const requested = await requester.client.post(`/milling-batches/${batchId}/oil-corrections/`, {
        oil_liters: '39.80',
        reason: 'Rilettura del contatore della centrifuga',
      })
      expect(requested.status(), await requested.text()).toBe(201)
      const created = await requested.json()
      correctionId = created.correction?.id ?? created.id
      expect(created.applied).toBe(false)

      const toast = page.locator('[data-test-subj="toast"]', { hasText: /Correzione olio da confermare|Oil correction to confirm/ })
      await expect(toast).toBeVisible({ timeout: 15_000 })
      // the whole toast is the link
      await toast.click()
      // the link opens the queue on the partita of the correction, highlighted for a few seconds
      await expect(page).toHaveURL(/\/queue$/)
      const card = page.locator(`[data-test-subj="queue-ticket-card"][data-ticket-id="${ticket.id}"]`)
      await expect(card).toBeVisible()
      await expect(card).toHaveAttribute('data-highlighted', 'true')
      await expect(page.locator('[data-test-subj="queue-ticket-card"][data-highlighted="true"]')).toHaveCount(1)
    } finally {
      if (correctionId) await requester.client.post(`/oil-corrections/${correctionId}/cancel/`)
      await requester.dispose()
      expect((await superuser.patch('/me/', { notification_preferences: before })).ok(), 'restore the preferences').toBeTruthy()
    }
  })

  test("NOT-1: il riepilogo mostra l'anteprima con l'oggetto neutro; con l'email disattivata non parte nulla", async ({ page }) => {
    await loginAs(page, 'office')
    const f2 = api(page)
    const customer = await f2.createCustomer('F2NOT', { email: 'cliente.not@example.org' })
    const ticket = await f2.createCompletedPartita({ customerNumber: customer.customer_number, grossKg: 275, oilLiters: '41.25' })
    expect((await f2.post(`/queue-tickets/${ticket.id}/set-status/`, { status: 'collected' })).ok(), 'collect the partita').toBeTruthy()

    const account = await f2.get(`/customers/${customer.id}/account/`)
    expect(account.ok(), `the account of the customer: HTTP ${account.status()}`).toBeTruthy()
    // the provisional credit born at the pickup (payments §2.2)
    const credit = ((await account.json()).credits ?? []).find((item) => item.ticket_id === ticket.id)
    expect(credit, 'the credit of the collected partita').toBeTruthy()

    await page.goto(`/credits?q=${encodeURIComponent(customer.customer_number)}`)
    const row = page.locator(`[data-test-subj="credits-row-${customer.id}"]`)
    await expect(row).toBeVisible()
    await row.locator('[data-test-subj="reminder-open"]').first().click()
    const modal = page.locator('[data-test-subj="reminder-modal"]')
    await expect(modal.locator('[data-test-subj="reminder-preview-subject"]')).toHaveText(
      new RegExp(`^(Riepilogo partita n\\. ${ticket.queue_number} – |Summary of batch no\\. ${ticket.queue_number} – )`),
    )
    await expect(modal.locator('[data-test-subj="reminder-preview"]')).not.toContainText(/sollecit|recupero crediti/i)
    await expect(modal.locator('[data-test-subj="reminder-last-payment"]')).toBeVisible()
    await expect(modal.locator('[data-test-subj="reminder-preview-warning-channel_disabled"]')).toBeVisible()

    const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/credits/remind/'))
    await modal.locator('[data-test-subj="reminder-send"]').click()
    expect((await sent).status()).toBe(202)
    const results = modal.locator('[data-test-subj="reminder-results"]')
    await expect(results).toHaveAttribute('data-state', 'none')
    await expect(results.locator('[data-test-subj="reminder-result-channel_disabled"]')).toContainText(': 1')

    const history = await f2.getJson(`/credits/${credit.id}/reminders/`)
    expect(history.results.map((item) => [item.channel, item.status, item.error_code])).toEqual([['email', 'skipped', 'channel_disabled']])
    for (const item of history.results) expect(Object.keys(item)).not.toContain('body')
  })
})
