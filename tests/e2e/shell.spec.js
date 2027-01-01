const { test, expect } = require('@playwright/test')
const { SEED_USERS, login, loginAs } = require('./authHelper')
// the tax code reserved for created customers: one left behind never outranks the seed's C0001
const { TEST_TAX_CODE } = require('./helpers/customers')

// The application shell (header, sidebar, the single undo, language) and the admin pages. The
// users tests that lived here are in users.spec.js (WP0 of fase-2-ux-offline.md).

async function createCustomer(page, { firstName, lastName }) {
  await page.getByRole('button', { name: /New customer|Nuovo cliente/i }).click()
  await page.locator('[data-test-subj="customer-form-last_name"]').fill(lastName)
  await page.locator('[data-test-subj="customer-form-first_name"]').fill(firstName)
  await page.locator('[data-test-subj="customer-form-tax_code"]').fill(TEST_TAX_CODE)
  await page.locator('[data-test-subj="customer-form-phone"]').fill('021234567')
  await page.locator('[data-test-subj="customer-form-street_name"]').fill('Garibaldi')
  await page.locator('[data-test-subj="customer-form-street_number"]').fill('12')
  await page.getByRole('button', { name: /Salva|Save/i }).first().click()
  await expect(page.locator('tbody tr').filter({ hasText: firstName })).toHaveCount(1)
}

// the crate tare and limit (updated_at changes at every save, even with the same values)
async function weighingSettings(request) {
  const response = await request.get('/api/v1/weighing-settings/')
  expect(response.ok(), 'GET /weighing-settings/').toBeTruthy()
  const { box_tare_kg: boxTare, single_box_weight_limit_kg: boxLimit } = await response.json()
  return { box_tare_kg: boxTare, single_box_weight_limit_kg: boxLimit }
}

async function customersNamed(request, name) {
  const response = await request.get(`/api/v1/customers/?search=${encodeURIComponent(name)}`)
  expect(response.ok()).toBeTruthy()
  const data = await response.json()
  return (data.results ?? data).filter((customer) => customer.first_name === name)
}

test.describe('Shell and Admin Flows', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("l'annulla unico dell'header toglie il cliente appena creato senza ricaricare la pagina", async ({ page, request }) => {
    // E1 and J6 of fase-2-ux-offline.md §4.2
    const suffix = Date.now().toString().slice(-6)
    const firstName = `Notify${suffix}`
    const lastName = 'Shell'
    const undoButton = page.locator('[data-test-subj="undo-button"]')

    await test.step('Create a customer to generate undo state and a notification', async () => {
      await page.goto('/customers')
      await expect(undoButton).toBeDisabled() // nothing done yet in this session
      await createCustomer(page, { firstName, lastName })
      // the row is the outbox's own until the server answers: wait for the stored customer
      await expect.poll(async () => (await customersNamed(request, firstName)).length).toBe(1)
    })

    await test.step('Open notification panel and clear notifications', async () => {
      const notificationsButton = page.getByRole('button', { name: /Notifiche|Notifications/i })
      await notificationsButton.click()
      await expect(page.getByRole('heading', { name: /Centro notifiche|Notification Center/i })).toBeVisible()
      await page.getByRole('button', { name: /Segna tutte come lette|Mark all as read/i }).click()
      await page.getByRole('button', { name: /Svuota tutto|Clear all/i }).click()
      await expect(page.locator('body')).toContainText(/Nessuna notifica|No notifications/i)
      await page.locator('[data-test-subj="notifications-panel"] [data-test-subj="drawer-close"]').click()
    })

    await test.step('The undo is in the header and says what it undoes; the sidebar has none', async () => {
      const sidebar = page.locator('[data-test-subj="app-sidebar"]')
      await expect(undoButton).toBeEnabled()
      // the label is what the undo does; its name, read out, says it is the undo
      await expect(undoButton).toHaveText(/^(Delete customer|Elimina il cliente) \S+$/)
      await expect(undoButton).toHaveAccessibleName(/^(Undo|Annulla): (Delete customer|Elimina il cliente) \S+$/)
      await expect(sidebar.locator('[data-test-subj="undo-button"]')).toHaveCount(0)
      await expect(page.locator('[data-test-subj="undo-button"]')).toHaveCount(1)
      const undoBox = await undoButton.boundingBox()
      const headerBox = await page.locator('[data-test-subj="shell-header"]').first().boundingBox()
      expect(undoBox.y).toBeGreaterThanOrEqual(headerBox.y)
      expect(undoBox.y + undoBox.height).toBeLessThanOrEqual(headerBox.y + headerBox.height + 1)
      await expect(page.getByRole('button', { name: /Notifiche|Notifications/i })).toBeVisible()
    })

    await test.step('Hiding the sidebar keeps the undo in the header', async () => {
      const sidebar = page.locator('[data-test-subj="app-sidebar"]')
      const toggle = page.locator('[data-test-subj="shell-sidebar-toggle"]')
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await toggle.click()
      await expect(sidebar).toHaveCount(0)
      await expect(toggle).toHaveAccessibleName(/Show navigation|Mostra navigazione/)
      await expect(undoButton).toBeInViewport()
      await expect(undoButton).toBeEnabled()
      await toggle.click()
      await expect(sidebar).toBeVisible()
      await expect(toggle).toHaveAccessibleName(/Hide navigation|Nascondi navigazione/)
    })

    await test.step('Undo without a full page navigation; the customer stays deleted after a reload', async () => {
      const navEvents = []
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) navEvents.push(frame.url())
      })
      const undone = page.waitForResponse((response) => response.request().method() === 'DELETE' && response.url().includes('/api/v1/customers/'))
      await undoButton.click()
      expect((await undone).ok()).toBeTruthy()
      await expect(page.locator('tbody tr', { hasText: firstName })).toHaveCount(0)
      expect(navEvents).toEqual([])
      await expect(undoButton).toBeDisabled() // nothing left to undo
      expect(await customersNamed(request, firstName)).toHaveLength(0)

      await page.reload()
      await expect(page.locator('[data-test-subj="customer-row-C0001"]')).toBeVisible()
      await expect(page.locator('tbody tr', { hasText: firstName })).toHaveCount(0)
    })
  })

  test("dopo un errore e dopo il cambio di utente non c'è nulla da annullare", async ({ page }) => {
    // E9 of fase-2-ux-offline.md §4.2. Saving the weighing settings with their current values
    // registers an undo and changes nothing: the seed stays as it is.
    // A session of its own: the logout below must not end the project's shared one (admin.json).
    await loginAs(page, 'admin')
    const undoButton = page.locator('[data-test-subj="undo-button"]')
    const save = page.locator('[data-test-subj="settings-weighing-save"]')
    const settingsBefore = await weighingSettings(page.request)

    await page.goto('/settings')
    await expect(page.locator('[data-test-subj="settings-box-tare"]')).not.toHaveValue('')
    await expect(save).toBeEnabled()
    await expect(undoButton).toBeDisabled()

    await test.step('A refused save registers no undo', async () => {
      await page.route('**/api/v1/weighing-settings/', (route) => (
        route.request().method() === 'PATCH'
          ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
          : route.continue()
      ))
      const refused = page.waitForResponse((response) => response.url().includes('/api/v1/weighing-settings/') && response.request().method() === 'PATCH')
      await save.click()
      expect((await refused).status()).toBe(500)
      await expect(page.locator('[data-test-subj="settings-weighing-error"]')).toContainText('HTTP 500')
      await expect(undoButton).toBeDisabled()
      await page.unroute('**/api/v1/weighing-settings/')
    })

    await test.step('A saved change can be undone by its author', async () => {
      const saved = page.waitForResponse((response) => response.url().includes('/api/v1/weighing-settings/') && response.request().method() === 'PATCH')
      await save.click()
      expect((await saved).ok()).toBeTruthy()
      await expect(undoButton).toBeEnabled()
      await expect(undoButton).toContainText(/Restore the weighing settings|Ripristina le impostazioni delle pesate/)
    })

    await test.step('Another user logging in on the same page has nothing to undo', async () => {
      // the same JavaScript session throughout: a reload would empty the undo by itself
      await page.evaluate(() => { window.__sameSession = true })
      await page.locator('[data-test-subj="shell-user-menu"]').click()
      await page.locator('[data-test-subj="shell-logout"]').click()
      await expect(page.locator('input[name="username"]')).toBeVisible()
      await page.locator('input[name="username"]').fill(SEED_USERS.office.username)
      await page.locator('input[name="password"]').fill(SEED_USERS.office.password)
      const loggedIn = page.waitForResponse((response) => response.url().includes('/api/v1/auth/login/'))
      await page.locator('button[type="submit"]').click()
      expect((await loggedIn).status()).toBe(200)
      await expect(page.locator('[data-test-subj="shell-user-menu"]')).toBeVisible()
      expect(await page.evaluate(() => window.__sameSession)).toBe(true)
      await expect(undoButton).toBeDisabled()
      await expect(undoButton).toHaveText(/^(Undo last action|Annulla ultima azione)$/)
    })

    expect(await weighingSettings(page.request)).toEqual(settingsBefore) // read as the office now
  })

  test('la lingua scelta nel menu utente resta dopo il reload', async ({ page }) => {
    await page.goto('/#/dashboard')
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')
    await expect(sidebar).toContainText('Weighings') // the E2E browser is English
    await page.locator('[data-test-subj="shell-user-menu"]').click()
    await page.locator('[data-test-subj="shell-language"]').selectOption('it')
    await expect(sidebar).toContainText('Pesate')
    await expect(page.locator('html')).toHaveAttribute('lang', 'it')

    await page.reload()
    await expect(sidebar).toContainText('Pesate')
    await expect(page.locator('html')).toHaveAttribute('lang', 'it')
  })

  test('il menu utente dice la versione che il server esegue', async ({ page }) => {
    await page.goto('/dashboard')
    await page.locator('[data-test-subj="shell-user-menu"]').click()
    // the development stack: neither the server nor the bundle has a release (the browser is English)
    await expect(page.locator('[data-test-subj="shell-app-version"]')).toHaveText('Version sviluppo')
    await page.locator('[data-test-subj="shell-language"]').selectOption('it')
    await expect(page.locator('[data-test-subj="shell-app-version"]')).toHaveText('Versione sviluppo')
  })

  test('admin routes render without runtime errors', async ({ page }) => {
    const runtimeErrors = []
    page.on('pageerror', (error) => runtimeErrors.push(error.message))

    const routeChecks = [
      { route: '/#/stats', text: /Statistiche|Statistics|Operational Statistics/i },
      { route: '/#/audit', text: /Registro attività|Activity log/i },
      { route: '/#/tablet_customers', text: /Vista tablet|Tablet view/i },
      { route: '/#/revenue_today', text: /Ricavi stimati|Estimated revenue/i },
      { route: '/#/debug', text: /Pulisci il database di produzione|Clean the production database/i },
    ]

    for (const check of routeChecks) {
      await test.step(`Open ${check.route}`, async () => {
        await page.goto(check.route)
        await expect(page.locator('body')).toContainText(check.text)
      })
    }

    expect(runtimeErrors).toEqual([])
  })

  test('dense pages expose the refreshed key UI sections', async ({ page }) => {
    await page.goto('/#/stats')
    await expect(page.locator('body')).toContainText(/Operational Statistics|Statistiche/i)
    await expect(page.locator('body')).toContainText(/Queue and predictions|Queue predictions/i)

    await page.goto('/#/revenue_today')
    await expect(page.locator('body')).toContainText(/Estimated revenue|Ricavi stimati/i)
    await expect(page.locator('body')).toContainText(/Totale stimato|Estimated total/i)

    await page.goto('/#/admin')
    await expect(page.locator('body')).toContainText(/Configurazione bilancia|Scale configuration/i)
    await expect(page.locator('body')).toContainText(/Impostazioni SSO|SSO settings/i)

    await page.goto('/#/tablet_customers')
    await expect(page.locator('body')).toContainText(/Tablet view|Vista tablet/i)
    await expect(page.locator('body')).toContainText(/Search|Cerca/i)

    await page.goto('/#/tanks')
    await expect(page.locator('body')).toContainText(/Botti e Serbatoi|Tanks/i)
    await expect(page.locator('body')).toContainText(/Movimenti recenti|Recent movements/i)
  })

  test('sidebar navigation can scroll on short viewports', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 640 })
    await page.goto('/#/dashboard')

    const nav = page.locator('[data-test-subj="shell-nav"]')
    await nav.evaluate((element) => {
      element.scrollIntoView({ block: 'end' })
    })

    await expect(page.getByRole('link', { name: /Debug/i })).toBeVisible()
    await expect(page.getByRole('link', { name: /Administration|Amministrazione/i })).toBeVisible()
  })
})
