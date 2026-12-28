const { test, expect } = require('@playwright/test')
const { login, withSetting } = require('./authHelper')
const { api } = require('./helpers/fase2')
const { openEdit } = require('./helpers/customers')
const { ticketCard } = require('./helpers/queue')

// F8 (docs/specs/fase-2-funzioni-competitor.md): "oil ready" notices from templates, with the
// customer's consent, queued to the Celery worker. No real SMS or email ever leaves: the
// channels point at 127.0.0.1:1 (nothing listens there) and are restored after each test.
// Customers are F8AVVnn (created here), the SMS template is restored in afterAll.

test.describe.configure({ timeout: 90_000 })

const UNREACHABLE_EMAIL = {
  notification_email_enabled: true,
  notification_smtp_host: '127.0.0.1',
  notification_smtp_port: 1,
  notification_smtp_use_tls: false,
  notification_from_email: 'frantoio@example.org',
}
const UNREACHABLE_SMS = { notification_sms_enabled: true, notification_sms_webhook_url: 'http://127.0.0.1:1/sms' }

let smsTemplate = null

async function readyPartita(page, fields = {}, consent = null) {
  const f8 = api(page)
  const customer = await f8.createCustomer('F8AVV', { email: 'cliente.avv@example.org', mobile: '+393330000000', ...fields })
  if (consent) {
    const saved = await f8.put(`/customers/${customer.id}/notification-consent/`, { consent_email: false, consent_sms: false, preferred_language: 'it', ...consent })
    expect(saved.ok(), `consent of ${customer.customer_number}`).toBeTruthy()
  }
  const ticket = await f8.createCompletedPartita({ customerNumber: customer.customer_number, grossKg: 275, oilKg: '37.79' })
  return { customer, ticket }
}

test.describe('Avvisi "olio pronto"', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test.afterAll(async ({ browser }) => {
    if (!smsTemplate) return
    const context = await browser.newContext()
    const page = await context.newPage()
    await login(page)
    const restored = await api(page).patch(`/notification-templates/${smsTemplate.id}/`, {
      subject: smsTemplate.subject, body: smsTemplate.body, is_active: smsTemplate.is_active,
    })
    expect(restored.ok(), 'restore the SMS template').toBeTruthy()
    await context.close()
  })

  test('AVV-1: l\'admin inserisce {oil_kg} dal badge, l\'anteprima mostra i kg e un segnaposto inventato dà errore', async ({ page }) => {
    const { ticket } = await readyPartita(page)
    const templates = await api(page).getJson('/notification-templates/')
    smsTemplate = templates.find((item) => item.event === 'oil_ready' && item.channel === 'sms' && item.language === 'it')
    expect(smsTemplate).toBeTruthy()

    await page.goto('/notification_templates')
    const row = page.locator('[data-test-subj="notice-template-row-oil_ready-sms-it"]')
    await expect(row).toBeVisible()
    await expect(page.locator('[data-test-subj="notice-template-row-oil_ready-email-en"]')).toBeVisible()
    await page.locator('[data-test-subj="notice-template-edit-oil_ready-sms-it"]').click()

    const flyout = page.locator('[data-test-subj="notice-template-flyout"]')
    const body = flyout.locator('[data-test-subj="notice-template-body"]')
    await body.fill('Olio pronto: ')
    await flyout.locator('[data-test-subj="notice-placeholder-oil_kg"]').click()
    await expect(body).toHaveValue('Olio pronto: {oil_kg}')
    await body.press('End')
    await body.pressSequentially(' kg')
    await expect(body).toHaveValue('Olio pronto: {oil_kg} kg')

    await flyout.locator('[data-test-subj="notice-preview-ticket"]').selectOption(String(ticket.id))
    await flyout.locator('[data-test-subj="notice-preview-run"]').click()
    const preview = flyout.locator('[data-test-subj="notice-preview"]')
    await expect(preview).toHaveAttribute('data-state', 'ok')
    await expect(flyout.locator('[data-test-subj="notice-preview-body"]')).toHaveText('Olio pronto: 37,79 kg') // the Italian template

    await body.fill('Olio pronto: {inventato}')
    await flyout.locator('[data-test-subj="notice-preview-run"]').click()
    await expect(preview).toHaveAttribute('data-state', 'error')
    await expect(preview).toContainText('{inventato}')
    await flyout.locator('[data-test-subj="notice-template-save"]').click()
    await expect(flyout.locator('[data-test-subj="notice-template-error"]')).toContainText('{inventato}')

    await body.fill('Olio pronto: {oil_kg} kg')
    const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith(`/notification-templates/${smsTemplate.id}/`))
    await flyout.locator('[data-test-subj="notice-template-save"]').click()
    expect((await saved).ok()).toBeTruthy()
    await expect(flyout).toHaveCount(0)
    await expect(row).toContainText('Olio pronto: {oil_kg} kg')
  })

  test('AVV-2: senza consenso il pulsante SMS è disabilitato con il motivo; registrato il consenso dalla scheda cliente si abilita', async ({ page }) => {
    await withSetting(page.request, UNREACHABLE_SMS, async () => {
      const { customer, ticket } = await readyPartita(page)
      await page.goto('/queue')
      const sms = ticketCard(page, ticket).locator('[data-test-subj="queue-notify-sms"]')
      await expect(sms).toHaveAttribute('data-reason', 'no_consent')
      await expect(sms).toBeDisabled()
      await expect(sms).toHaveAttribute('aria-label', /consent/i)

      await page.goto('/customers')
      const form = await openEdit(page, customer.customer_number)
      const panel = form.locator('[data-test-subj="notice-consent-panel"]')
      await expect(panel.locator('[data-test-subj="notice-consent-sms"]')).toHaveAttribute('aria-checked', 'false')
      await panel.locator('[data-test-subj="notice-consent-sms"]').click()
      const put = page.waitForResponse((response) => response.request().method() === 'PUT' && response.url().endsWith(`/customers/${customer.id}/notification-consent/`))
      await panel.locator('[data-test-subj="notice-consent-save"]').click()
      expect((await put).ok()).toBeTruthy()
      await expect(panel.locator('[data-test-subj="notice-consent-updated"]')).not.toContainText(/Mai registrato|Never recorded/)
      // the consent has its own save: the customer form is still open and unchanged
      await expect(form).toBeVisible()

      await page.goto('/queue')
      await expect(sms).toBeEnabled()
      await expect(sms).not.toHaveAttribute('data-reason', /.+/)
    })
  })

  test('AVV-3: con un SMTP irraggiungibile l\'avviso passa da "in invio" a "non inviato" senza errori nella pagina', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (error) => pageErrors.push(error.message))
    await withSetting(page.request, UNREACHABLE_EMAIL, async () => {
      const { ticket } = await readyPartita(page, {}, { consent_email: true })
      await page.goto('/queue')
      const card = ticketCard(page, ticket)
      const email = card.locator('[data-test-subj="queue-notify-email"]')
      await expect(email).toBeEnabled()
      await email.click()
      const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/notifications/customer/'))
      await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
      const response = await sent
      expect(response.status()).toBe(202)
      expect(response.request().headers()['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/)
      expect((await response.json()).results.email).toMatchObject({ ok: true, status: 'queued' })

      const status = card.locator('[data-test-subj="notice-status"]')
      // three attempts with backoff (about 3 s): "sending" first, then "not sent"
      await expect(status).toHaveAttribute('data-status', 'queued')
      await expect(status).toContainText(/in invio|sending/i)
      await expect(status).toHaveAttribute('data-status', 'failed', { timeout: 30_000 })
      await expect(status).toContainText(/non inviato|not sent/i)
      const notices = await api(page).getJson(`/customer-notifications/?ticket_id=${ticket.id}`)
      expect(notices.results[0]).toMatchObject({ channel: 'email', status: 'failed', error_code: 'smtp_error' })
    })
    await expect(page.locator('[data-test-subj="toast"][data-toast-color="red"]')).toHaveCount(0)
    expect(pageErrors).toEqual([])
  })

  test('AVV-4: "Avvisa i pronti" mostra il riepilogo di accodati e saltati', async ({ page }) => {
    await withSetting(page.request, UNREACHABLE_EMAIL, async () => {
      await readyPartita(page, {}, { consent_email: true }) // queued
      await readyPartita(page) // no consent: skipped
      await page.goto('/queue')
      await page.locator('[data-test-subj="notice-bulk"]').click()
      const modal = page.locator('[data-test-subj="notice-bulk-modal"]')
      await expect(modal.locator('[data-test-subj="notice-bulk-count"]')).toContainText(/\d+/)
      await modal.locator('[data-test-subj="notice-bulk-channel-sms"]').uncheck()
      const bulk = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/notifications/oil-ready/bulk/'))
      await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
      const result = await (await bulk).json()
      expect(result.queued).toBeGreaterThanOrEqual(1)
      expect(result.skipped).toBeGreaterThanOrEqual(1)
      expect(result.by_reason.no_consent).toBeGreaterThanOrEqual(1)

      const summary = page.locator('[data-test-subj="notice-bulk-summary"]')
      await expect(summary).toContainText(`${result.queued}`)
      await expect(summary).toContainText(new RegExp(`${result.queued} (notices sending|avvisi in invio), ${result.skipped} (skipped|saltati)`))
      await expect(summary.locator('[data-test-subj="notice-bulk-reason-no_consent"]')).toContainText(`${result.by_reason.no_consent}`)
      await expect(modal).toHaveCount(0)
    })
  })
})
