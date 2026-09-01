const { test, expect } = require('@playwright/test')
const { login } = require('./authHelper')

async function createCustomer(page, { firstName, lastName }) {
  await page.getByRole('button', { name: /New customer|Nuovo cliente/i }).click()
  await page.getByPlaceholder('Rossi', { exact: true }).fill(lastName)
  await page.getByPlaceholder('Mario', { exact: true }).fill(firstName)
  await page.getByPlaceholder('RSSMRA80A01H501U').fill('RSSMRA80A01H501U')
  await page.getByPlaceholder('+39 02 1234567').fill('021234567')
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
      await page.getByRole('button', { name: /Chiudi notifica|Close notification/i }).first().click()
    })

    await test.step('Collapse sidebar and verify action buttons remain inside the rail', async () => {
      const sidebar = page.locator('aside')
      const collapseButton = sidebar.locator('button').first()
      await collapseButton.click()
      await page.waitForTimeout(250)

      const undoButton = page.getByRole('button', { name: /Annulla|Undo/i }).first()
      const notificationsButton = page.getByRole('button', { name: /Notifiche|Notifications/i }).first()
      await expect(undoButton).toBeVisible()
      await expect(notificationsButton).toBeVisible()

      const sidebarBox = await sidebar.boundingBox()
      const undoBox = await undoButton.boundingBox()
      const notificationsBox = await notificationsButton.boundingBox()

      expect(sidebarBox).toBeTruthy()
      expect(undoBox).toBeTruthy()
      expect(notificationsBox).toBeTruthy()
      expect(undoBox.x).toBeGreaterThanOrEqual(sidebarBox.x)
      expect(notificationsBox.x).toBeGreaterThanOrEqual(sidebarBox.x)
      expect(undoBox.x + undoBox.width).toBeLessThanOrEqual(sidebarBox.x + sidebarBox.width + 4)
      expect(notificationsBox.x + notificationsBox.width).toBeLessThanOrEqual(sidebarBox.x + sidebarBox.width + 4)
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
      await page.waitForTimeout(1000)
      expect(navEvents.length).toBe(beforeUndoNavCount)
      await expect(page.locator('main')).not.toContainText(`${firstName} ${lastName}`)
    })
  })

  test('users page supports create role change disable reset password and delete', async ({ page }) => {
    const suffix = Date.now().toString().slice(-6)
    const username = `pw.user.${suffix}`

    await test.step('Create a user', async () => {
      await page.goto('/users')
      await page.getByRole('button', { name: /Nuovo utente|New user/i }).click()
      await page.getByPlaceholder('Es. mario.rossi').fill(username)
      await page.locator('input[type="password"]').first().fill('Password123!')
      await page.getByRole('button', { name: /Crea utente|Create user/i }).click()
      await expect(page.locator('tbody tr', { hasText: username })).toBeVisible()
    })

    await test.step('Change role and disable the user', async () => {
      const row = page.locator('tbody tr', { hasText: username }).first()
      await row.locator('select').first().selectOption('office')
      await expect(row).toContainText(/Ufficio|Office/i)
      await row.getByRole('button', { name: /Attivo|Active/i }).click()
      await expect(row).toContainText(/Disabilitato|Disabled/i)
    })

    await test.step('Reset password for the user', async () => {
      const row = page.locator('tbody tr', { hasText: username }).first()
      await row.locator('button[title="Reset password"]').click()
      await page.locator('input[type="password"]').last().fill('Password456!')
      await page.getByRole('button', { name: /Aggiorna password|Update password/i }).click()
      await expect(page.locator('body')).not.toContainText(/Reset password per|Reset password for/i)
    })

    await test.step('Delete the user', async () => {
      page.once('dialog', (dialog) => dialog.accept())
      const row = page.locator('tbody tr', { hasText: username }).first()
      await row.locator('button[title="Elimina utente"], button[title="Delete user"]').click()
      await expect(page.locator('tbody tr', { hasText: username })).toHaveCount(0)
    })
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
    await expect(page.locator('body')).toContainText(/Totale stimato/i)

    await page.goto('/#/admin')
    await expect(page.locator('body')).toContainText(/Configurazione Bilancia/i)
    await expect(page.locator('body')).toContainText(/Impostazioni SSO/i)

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

    const nav = page.locator('nav.app-nav')
    await nav.evaluate((element) => {
      element.scrollTop = element.scrollHeight
    })

    await expect(page.getByRole('button', { name: /Debug/i })).toBeVisible()
    await expect(page.getByRole('button', { name: /Administration|Amministrazione|Configurazione/i })).toBeVisible()
  })
})