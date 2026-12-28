const { test, expect, devices } = require('@playwright/test')
const { login, loginAs } = require('./authHelper')

// The shell on the milling tablet, in the forklift's fullscreen views and on a phone
// (fase-2-ux-offline.md §2.4, case J2 of §4.2). The `@tablet` and `@phone` tags select the
// Playwright projects of WP4; the device is also set here, so the specs mean the same thing in
// any project.
const TOUCH_TABLET = { viewport: { width: 1280, height: 800 }, hasTouch: true }
// defaultBrowserType cannot change inside a file (it needs another worker): Pixel 7 is Chromium anyway
const { defaultBrowserType: _browser, ...PIXEL_7 } = devices['Pixel 7']

// measured until it holds: a layout switch (shell -> fullscreen) can replace the element
// between the visibility check and the measure
async function expectTouchTarget(locator, what) {
  await expect(locator, what).toBeInViewport()
  await expect.poll(async () => {
    const box = await locator.boundingBox()
    return box ? Math.min(box.height, box.width) : 0
  }, { message: `${what}: at least 48×48 px` }).toBeGreaterThanOrEqual(48)
}

// the crate tare and limit (updated_at changes at every save, even with the same values)
async function weighingSettings(request) {
  const response = await request.get('/api/v1/weighing-settings/')
  expect(response.ok(), 'GET /weighing-settings/').toBeTruthy()
  const { box_tare_kg: boxTare, single_box_weight_limit_kg: boxLimit } = await response.json()
  return { box_tare_kg: boxTare, single_box_weight_limit_kg: boxLimit }
}

const isCoarsePointer = (page) => page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)

test.describe('Tablet in molitura @tablet', () => {
  test.use(TOUCH_TABLET)

  test("@tablet in orizzontale la sidebar è chiusa, l'annulla è nell'header e i bersagli sono da 48 px", async ({ page }) => {
    await loginAs(page, 'tablet')
    await page.goto('/queue')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Active Queue|Coda Attiva/i)
    expect(await isCoarsePointer(page)).toBe(true) // touch mode comes from the screen, no setting

    await test.step('The board gets the whole width; the undo needs no menu', async () => {
      await expect(page.locator('[data-test-subj="app-sidebar"]')).toHaveCount(0)
      await expect(page.locator('[data-test-subj="shell-sidebar-toggle"]')).toHaveAttribute('aria-pressed', 'false')
      await expect(page.locator('[data-test-subj="undo-button"]')).toBeDisabled() // nothing done yet
      for (const subj of ['shell-sidebar-toggle', 'undo-button', 'shell-notifications', 'shell-user-menu']) {
        await expectTouchTarget(page.locator(`[data-test-subj="${subj}"]`), subj)
      }
    })

    await test.step('The sidebar opens on request, with 48 px entries', async () => {
      await page.locator('[data-test-subj="shell-sidebar-toggle"]').tap()
      const sidebar = page.locator('[data-test-subj="app-sidebar"]')
      await expect(sidebar).toBeVisible()
      await expectTouchTarget(sidebar.locator('[data-test-subj="shell-nav-item-queue"]'), 'queue entry')
      await sidebar.locator('[data-test-subj="shell-nav-item-settings"]').tap()
      await expect(page).toHaveURL(/\/settings$/)
    })
  })

  test('@tablet la vista a tutto schermo ha pulsanti da 48 px e il menu a riquadri', async ({ page }) => {
    await loginAs(page, 'tablet')
    await page.goto('/tablet_customers')
    await expect(page.locator('[data-test-subj="fullscreen-logout"]')).toBeVisible()
    for (const subj of ['undo-button', 'fullscreen-back', 'fullscreen-home', 'fullscreen-nav-menu', 'fullscreen-logout']) {
      await expectTouchTarget(page.locator(`[data-test-subj="${subj}"]`), subj)
    }

    await page.locator('[data-test-subj="fullscreen-nav-menu"]').tap()
    const keypad = page.locator('[data-test-subj="fullscreen-nav-keypad"]')
    await expect(keypad).toBeVisible()
    await expect(keypad.locator('[data-test-subj="fullscreen-nav-tablet_customers"]')).toHaveCount(0) // the current page
    const queueTile = keypad.locator('[data-test-subj="fullscreen-nav-queue"]')
    await expectTouchTarget(queueTile, 'queue tile')
    await queueTile.tap()
    await expect(page).toHaveURL(/\/queue$/)
  })

  test('@tablet la modalità touch si sceglie dal menu utente e resta sul dispositivo', async ({ page }) => {
    await loginAs(page, 'tablet')
    await page.goto('/queue')
    const sidebar = page.locator('[data-test-subj="app-sidebar"]')
    const touchMode = page.locator('[data-test-subj="shell-touch-mode"]')
    await expect(sidebar).toHaveCount(0)

    await page.locator('[data-test-subj="shell-user-menu"]').tap()
    await expect(touchMode).toHaveValue('auto')
    await touchMode.selectOption('off')
    await expect(sidebar).toBeVisible() // a mouse layout: the sidebar is back
    const bellBox = await page.locator('[data-test-subj="shell-notifications"]').boundingBox()
    expect(bellBox.height).toBeLessThan(48)
    expect(await page.evaluate(() => window.localStorage.getItem('oilmill-touch-mode'))).toBe('off')

    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Active Queue|Coda Attiva/i)
    await expect(sidebar).toBeVisible()

    await page.locator('[data-test-subj="shell-user-menu"]').tap()
    await expect(touchMode).toHaveValue('off')
    await touchMode.selectOption('auto')
    await expect(sidebar).toHaveCount(0)
  })

  test("@tablet se la descrizione non entra nel pulsante, l'annulla la mostra intera e chiede conferma", async ({ page }) => {
    // Saving the weighing settings with their current values registers an undo and changes
    // nothing; the undo sends the same values back.
    await login(page) // the superuser of the project's session
    const settingsBefore = await weighingSettings(page.request)
    await page.goto('/settings')
    await expect(page.locator('[data-test-subj="settings-box-tare"]')).not.toHaveValue('')
    const saved = page.waitForResponse((response) => response.url().includes('/api/v1/weighing-settings/') && response.request().method() === 'PATCH')
    await page.locator('[data-test-subj="settings-weighing-save"]').tap()
    expect((await saved).ok()).toBeTruthy()

    const undoButton = page.locator('[data-test-subj="undo-button"]')
    await expect(undoButton).toBeEnabled()
    await expectTouchTarget(undoButton, 'undo')
    // the tablet header gives the label 16rem: "Undo: Restore the weighing settings" is cut
    const cut = await undoButton.locator('.euiButtonEmpty__text').evaluate((text) => text.scrollWidth > text.clientWidth + 1)
    expect(cut, 'the label is truncated on this tablet').toBe(true)

    const patches = []
    page.on('request', (sent) => {
      if (sent.method() === 'PATCH' && sent.url().includes('/api/v1/weighing-settings/')) patches.push(sent.postDataJSON())
    })
    await undoButton.tap()
    await expect(page.locator('[data-test-subj="undo-description"]')).toHaveText(/^(Restore the weighing settings|Ripristina le impostazioni delle pesate)$/)
    expect(patches).toEqual([]) // nothing undone before the whole text was shown
    const confirm = page.locator('[data-test-subj="undo-confirm"]')
    await expectTouchTarget(confirm, 'confirm')
    await confirm.tap()
    await expect(undoButton).toBeDisabled()
    expect(patches).toEqual([settingsBefore])
    expect(await weighingSettings(page.request)).toEqual(settingsBefore)
  })

  test("@tablet in verticale la navigazione è nel menu e l'annulla resta nell'header", async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 1280 })
    await loginAs(page, 'tablet')
    await page.goto('/queue')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Active Queue|Coda Attiva/i)
    for (const subj of ['shell-nav-toggle', 'undo-button', 'shell-notifications', 'shell-user-menu']) {
      await expectTouchTarget(page.locator(`[data-test-subj="${subj}"]`), subj)
    }
    await page.locator('[data-test-subj="shell-nav-toggle"]').tap()
    const entry = page.locator('[data-test-subj="shell-nav-item-tablet_customers"]')
    await expectTouchTarget(entry, 'tablet view entry')
    await entry.tap()
    await expect(page).toHaveURL(/\/tablet_customers$/)

    // below 992 px back, home and logout are tiles of the fullscreen menu
    await expect(page.locator('[data-test-subj="fullscreen-nav-menu"]')).toBeVisible() // the fullscreen header is up
    await expect(page.locator('[data-test-subj="fullscreen-logout"]')).toHaveCount(0)
    await expectTouchTarget(page.locator('[data-test-subj="undo-button"]'), 'undo in the fullscreen header')
    await page.locator('[data-test-subj="fullscreen-nav-menu"]').tap()
    const keypad = page.locator('[data-test-subj="fullscreen-nav-keypad"]')
    await expectTouchTarget(keypad.locator('[data-test-subj="fullscreen-home"]'), 'home tile')
    await keypad.locator('[data-test-subj="fullscreen-logout"]').tap()
    await expect(page.locator('input[name="username"]')).toBeVisible()
  })
})

test.describe('Telefono @phone', () => {
  test.use(PIXEL_7)

  test("@phone l'annulla mostra cosa annulla e chiede conferma prima di farlo", async ({ page }) => {
    // Saving the weighing settings with their current values registers an undo and changes
    // nothing; the undo sends the same values back.
    await login(page) // the superuser of the project's session
    const settingsBefore = await weighingSettings(page.request)
    await page.goto('/settings')
    await expect(page.locator('[data-test-subj="settings-box-tare"]')).not.toHaveValue('')
    const undoButton = page.locator('[data-test-subj="undo-button"]')
    await expect(undoButton).toBeDisabled()
    await expect(page.locator('[data-test-subj="shell-nav-toggle"]')).toBeInViewport()

    const saved = page.waitForResponse((response) => response.url().includes('/api/v1/weighing-settings/') && response.request().method() === 'PATCH')
    await page.locator('[data-test-subj="settings-weighing-save"]').tap()
    expect((await saved).ok()).toBeTruthy()
    await expect(undoButton).toBeEnabled()
    await expect(undoButton).toHaveText(/^(Undo|Annulla)$/) // no room for the description in the header
    await expectTouchTarget(undoButton, 'undo')

    const patches = []
    page.on('request', (sent) => {
      if (sent.method() === 'PATCH' && sent.url().includes('/api/v1/weighing-settings/')) patches.push(sent.postDataJSON())
    })
    await undoButton.tap()
    await expect(page.locator('[data-test-subj="undo-description"]')).toHaveText(/Restore the weighing settings|Ripristina le impostazioni delle pesate/)
    expect(patches).toEqual([]) // nothing undone before the confirmation
    const confirm = page.locator('[data-test-subj="undo-confirm"]')
    await expectTouchTarget(confirm, 'confirm')
    const undone = page.waitForResponse((response) => response.url().includes('/api/v1/weighing-settings/') && response.request().method() === 'PATCH')
    await confirm.tap()
    expect((await undone).ok()).toBeTruthy()
    expect(patches).toEqual([settingsBefore])
    await expect(undoButton).toBeDisabled()
    await expect(page.locator('[data-test-subj="undo-popover"]')).toHaveCount(0)
    expect(await weighingSettings(page.request)).toEqual(settingsBefore)
  })
})
