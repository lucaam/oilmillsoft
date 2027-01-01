const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')
const { anonymousContext, api } = require('./helpers/api')

// Price list, open credits and notification templates: the three menu entries with their
// pages, by role, and the shared test data helpers (helpers/api.js) the specs build on.
const PRICE_LIST = /^(Listino|Price list)$/
const CREDITS = /^(Crediti aperti|Open credits)$/
const TEMPLATES = /^(Modelli di notifica|Notification templates)$/
const DENIED = /Non hai permesso|You do not have permission/i

test.describe('Menu e accesso: listino, crediti aperti e modelli di notifica', () => {
  test("l'amministratore vede listino, crediti aperti e modelli di notifica nel menu e li apre", async ({ page }) => {
    await loginAs(page, 'admin')
    await page.goto('/dashboard')
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')

    await test.step('The three entries are in the menu', async () => {
      await expect(sidebar.getByRole('link', { name: PRICE_LIST })).toBeVisible()
      await expect(sidebar.getByRole('link', { name: CREDITS })).toBeVisible()
      await expect(sidebar.getByRole('link', { name: TEMPLATES })).toBeVisible()
    })

    await test.step('Each opens its page', async () => {
      await sidebar.getByRole('link', { name: PRICE_LIST }).click()
      await expect(page).toHaveURL(/\/price_list$/)
      await expect(page.getByRole('heading', { name: PRICE_LIST })).toBeVisible()
      await sidebar.getByRole('link', { name: CREDITS }).click()
      await expect(page).toHaveURL(/\/credits$/)
      await expect(page.getByRole('heading', { name: CREDITS })).toBeVisible()
      await sidebar.getByRole('link', { name: TEMPLATES }).click()
      await expect(page).toHaveURL(/\/notification_templates$/)
      await expect(page.getByRole('heading', { name: TEMPLATES })).toBeVisible()
    })
  })

  test("l'ufficio vede listino e crediti aperti; i modelli di notifica sono degli amministratori", async ({ page }) => {
    await loginAs(page, 'office')
    await page.goto('/dashboard')
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')
    await expect(sidebar.getByRole('link', { name: PRICE_LIST })).toBeVisible()
    await expect(sidebar.getByRole('link', { name: CREDITS })).toBeVisible()
    await expect(sidebar.getByRole('link', { name: TEMPLATES })).toHaveCount(0)
    await sidebar.getByRole('link', { name: CREDITS }).click()
    await expect(page.locator('[data-test-subj="credits-page"]')).toBeVisible()
    await page.goto('/notification_templates')
    await expect(page.locator('body')).toContainText(DENIED)
  })

  test('il tablet non vede le nuove voci e le pagine gli sono negate', async ({ page }) => {
    await loginAs(page, 'tablet')
    await page.goto('/queue')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/^(Coda|Queue)$/)
    await expect(page.getByRole('link', { name: PRICE_LIST })).toHaveCount(0)
    await expect(page.getByRole('link', { name: CREDITS })).toHaveCount(0)
    await expect(page.getByRole('link', { name: TEMPLATES })).toHaveCount(0)
    for (const path of ['/price_list', '/credits', '/notification_templates']) {
      await page.goto(path)
      await expect(page.locator('body')).toContainText(DENIED)
    }
  })

  test('il mulettista non vede i crediti aperti, né nel menu né per indirizzo', async ({ page }) => {
    await loginAs(page, 'forklift')
    await page.goto('/weighings')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pesate|Weighings/i)
    await expect(page.locator('[data-test-subj="app-sidebar"]')).toBeVisible()
    await expect(page.getByRole('link', { name: CREDITS })).toHaveCount(0)
    await page.goto('/credits')
    await expect(page.locator('body')).toContainText(DENIED)
  })

  test('gli helper createCustomer e createCompletedPartita creano via API un cliente e una partita completata', async ({ page, browser }) => {
    // as the office: the full milling slot is raised (and restored) by the superuser from a
    // context of its own
    await loginAs(page, 'office')
    const f2 = api(page)
    const capacity = (await f2.getJson('/app-settings/')).milling_capacity

    const customer = await test.step('A customer with the package prefix and a name without the number', async () => {
      const created = await f2.createCustomer('F2WP0')
      expect(created.customer_number).toMatch(/^F2WP0\d{2}$/)
      expect(created.full_name).toMatch(/^Fase Collaudo [A-Z]+$/)
      expect((await f2.customerByNumber(created.customer_number)).id).toBe(created.id)
      return created
    })

    const ticket = await test.step('A completed partita with its oil, and the capacity as it was', async () => {
      const completed = await f2.createCompletedPartita({ customerNumber: customer.customer_number, grossKg: 275, oilLiters: '41.25' })
      expect(completed.status).toBe('completed')
      expect(completed.customer.customer_number).toBe(customer.customer_number)
      expect(completed.weighings).toHaveLength(1)
      expect(completed.batch.oil_liters).toBe('41.25')
      expect((await f2.getJson('/app-settings/')).milling_capacity).toBe(capacity)
      return completed
    })

    await test.step('An anonymous context has no session and opens the public page of a new link', async () => {
      const token = await f2.reissuePublicToken(ticket.weighings[0])
      const anonymous = await anonymousContext(browser)
      try {
        expect((await anonymous.request.get('/api/v1/customers/')).status()).toBe(403)
        expect((await (await anonymous.request.get('/api/v1/auth/state/')).json()).authenticated).toBe(false)
        expect((await anonymous.request.get(`/api/v1/public/links/${token}/`)).status()).toBe(200)
      } finally {
        await anonymous.close()
      }
    })
  })
})
