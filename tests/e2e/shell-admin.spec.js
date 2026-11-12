const { test, expect } = require('@playwright/test')
const { csrfHeaders, login } = require('./authHelper')

async function createCustomer(page, { firstName, lastName }) {
  await page.getByRole('button', { name: /New customer|Nuovo cliente/i }).click()
  await page.getByPlaceholder('Rossi', { exact: true }).fill(lastName)
  await page.getByPlaceholder('Mario', { exact: true }).fill(firstName)
  await page.getByPlaceholder('RSSMRA80A01H501U').fill('RSSMRA80A01H501U')
  await page.getByPlaceholder('+39 02 1234567').fill('021234567')
  await page.getByPlaceholder('Garibaldi').fill('Garibaldi')
  await page.getByPlaceholder('12 oppure 12/A').fill('12')
  await page.getByRole('button', { name: /Salva|Save/i }).first().click()
  await expect(page.locator('tbody tr').filter({ hasText: new RegExp(`${firstName}\\s*${lastName}`) })).toHaveCount(1)
}

test.describe('Shell and Admin Flows', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test('sidebar collapse keeps actions clickable and notifications can be managed', async ({ page }) => {
    const suffix = Date.now().toString().slice(-6)
    const firstName = `Notify${suffix}`
    const lastName = 'Shell'

    await test.step('Create a customer to generate undo state and a notification', async () => {
      await page.goto('/customers')
      await createCustomer(page, { firstName, lastName })
    })

    await test.step('Open notification panel and clear notifications', async () => {
      const notificationsButton = page.getByRole('button', { name: /Notifiche|Notifications/i })
      await notificationsButton.click()
      await expect(page.getByRole('heading', { name: /Centro notifiche|Notification Center/i })).toBeVisible()
      await page.getByRole('button', { name: /Segna tutte come lette|Mark all as read/i }).click()
      await page.getByRole('button', { name: /Svuota tutto|Clear all/i }).click()
      await expect(page.locator('body')).toContainText(/Nessuna notifica|No notifications/i)
      await page.getByRole('button', { name: /Close this dialog/i }).click()
    })

    await test.step('Sidebar keeps undo inside the rail and header keeps notifications', async () => {
      const sidebar = page.locator('[data-test-subj="app-sidebar"]')
      const undoButton = sidebar.getByRole('button', { name: /Annulla|Undo/i }).first()
      await expect(undoButton).toBeVisible()
      await expect(page.getByRole('button', { name: /Notifiche|Notifications/i })).toBeVisible()

      const sidebarBox = await sidebar.boundingBox()
      const undoBox = await undoButton.boundingBox()
      expect(sidebarBox).toBeTruthy()
      expect(undoBox).toBeTruthy()
      expect(undoBox.x).toBeGreaterThanOrEqual(sidebarBox.x)
      expect(undoBox.x + undoBox.width).toBeLessThanOrEqual(sidebarBox.x + sidebarBox.width + 4)

      const toggle = page.locator('[data-test-subj="shell-sidebar-toggle"]')
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await toggle.click()
      await expect(sidebar).toHaveCount(0)
      await expect(toggle).toHaveAccessibleName(/Show navigation|Mostra navigazione/)
      await toggle.click()
      await expect(sidebar).toBeVisible()
      await expect(toggle).toHaveAccessibleName(/Hide navigation|Nascondi navigazione/)
    })

    await test.step('Use undo without a full page navigation', async () => {
      const navEvents = []
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) {
          navEvents.push(frame.url())
        }
      })

      const undoButton = page.getByRole('button', { name: /Annulla|Undo/i }).first()
      const beforeUndoNavCount = navEvents.length
      await undoButton.click()
      await expect(page.locator('main')).not.toContainText(`${firstName} ${lastName}`)
      expect(navEvents.length).toBe(beforeUndoNavCount)
    })
  })

  test('users page supports create role change disable reset password and delete', async ({ page }) => {
    const suffix = Date.now().toString().slice(-6)
    const username = `pw.user.${suffix}`

    await test.step('Create a user', async () => {
      await page.goto('/users')
      await page.locator('[data-test-subj="users-new"]').click()
      await page.locator('[data-test-subj="users-create-username"]').fill(username)
      await page.locator('[data-test-subj="users-create-password"]').fill('Password123!')
      await page.locator('[data-test-subj="users-create-submit"]').click()
      await expect(page.locator('tbody tr', { hasText: username })).toBeVisible()
    })

    await test.step('Change role and disable the user', async () => {
      const row = page.locator('tbody tr', { hasText: username }).first()
      await row.locator('select').first().selectOption('office')
      await expect(row.locator('select').first()).toHaveValue('office')
      await page.reload()
      await expect(page.locator('tbody tr', { hasText: username }).first().locator('select').first()).toHaveValue('office')
      await row.getByRole('button', { name: /Attivo|Active/i }).click()
      await expect(row).toContainText(/Disabilitato|Disabled/i)
    })

    await test.step('Reset password for the user', async () => {
      const row = page.locator('tbody tr', { hasText: username }).first()
      await row.getByRole('button', { name: /Reimposta password|Reset password/ }).click()
      await page.locator('[data-test-subj="users-reset-new-password"]').fill('Password456!')
      await page.getByRole('button', { name: /Aggiorna password|Update password/i }).click()
      await expect(page.locator('[data-test-subj="users-reset-submit"]')).toHaveCount(0)
    })

    await test.step('Delete the user', async () => {
      const row = page.locator('tbody tr', { hasText: username }).first()
      await row.getByRole('button', { name: /Elimina utente|Delete user/i }).click()
      await page.getByRole('button', { name: /^(Elimina|Delete)$/ }).click()
      await expect(page.locator('tbody tr', { hasText: username })).toHaveCount(0)
    })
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

  test("l'eliminazione multipla segnala quelle rifiutate e completa le altre", async ({ page }) => {
    const suffix = Date.now().toString().slice(-6)
    const api = page.request
    const headers = await csrfHeaders(api)
    const created = []
    for (const name of ['bulk.a', 'bulk.b']) {
      const response = await api.post('/api/v1/users/', { data: { username: `${name}.${suffix}`, password: 'Password123!', role: 'viewer' }, headers })
      expect(response.ok()).toBeTruthy()
      created.push(await response.json())
    }
    await page.goto('/users')
    for (const user of created) {
      await page.locator('tbody tr', { hasText: user.username }).locator('input[type="checkbox"]').check()
    }
    // meanwhile another office PC deletes one of them: that deletion answers 404
    expect((await api.delete(`/api/v1/users/${created[0].id}/delete/`, { headers })).status()).toBeLessThan(300)

    await page.locator('[data-test-subj="users-bulk-delete"]').click()
    await page.getByRole('button', { name: /^(Elimina|Delete)$/ }).click()
    await expect(page.locator('.euiToast')).toContainText(/Eliminazioni non riuscite: 1|Deletions that failed: 1/)
    await expect(page.locator('.euiToast')).toContainText('Utente non trovato.')
    await expect(page.locator('tbody tr', { hasText: created[1].username })).toHaveCount(0)
    expect((await (await api.get('/api/v1/users/')).json()).some((user) => user.id === created[1].id)).toBe(false)
  })

  test('admin routes render without runtime errors', async ({ page }) => {
    const runtimeErrors = []
    page.on('pageerror', (error) => runtimeErrors.push(error.message))

    const routeChecks = [
      { route: '/#/stats', text: /Statistiche|Statistics|Operational Statistics/i },
      { route: '/#/audit', text: /Movimenti|Audit/i },
      { route: '/#/tablet_customers', text: /Vista Tablet Clienti|Tablet Customers View/i },
      { route: '/#/revenue_today', text: /Ricavi stimati|Estimated revenue/i },
      { route: '/#/debug', text: /Debug Panel|Reset Database/i },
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
    await expect(page.locator('body')).toContainText(/Tablet Customers View|Vista Tablet Clienti/i)
    await expect(page.locator('body')).toContainText(/Search|Cerca/i)

    await page.goto('/#/tanks')
    await expect(page.locator('body')).toContainText(/Botti e Serbatoi|Tanks/i)
    await expect(page.locator('body')).toContainText(/Movimenti recenti|Recent movements/i)
  })

  test('sidebar navigation can scroll on short viewports', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 640 })
    await page.goto('/#/dashboard')

    const nav = page.locator('nav.euiSideNav')
    await nav.evaluate((element) => {
      element.scrollIntoView({ block: 'end' })
    })

    await expect(page.getByRole('link', { name: /Debug/i })).toBeVisible()
    await expect(page.getByRole('link', { name: /Administration|Amministrazione/i })).toBeVisible()
  })
})