const { test, expect } = require('@playwright/test')
const { createUser, csrfHeaders, login, loginAs, logout, withSetting } = require('./authHelper')

test.describe('Impostazioni', () => {
  test('un amministratore salva le impostazioni operative', async ({ page }) => {
    await loginAs(page, 'admin')
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: /Impostazioni|Settings/i }).first()).toBeVisible()
    // Save waits for the stored values (saving the placeholders would reset the prices)
    await expect(page.locator('[data-test-subj="settings-operational-save"]')).toBeEnabled()

    const saveResponse = page.waitForResponse((resp) => resp.url().includes('/api/v1/app-settings/') && resp.request().method() === 'PATCH')
    await page.locator('[data-test-subj="settings-operational-save"]').click()
    const response = await saveResponse
    expect(response.status()).toBe(200)
    // kilos and euros leave the page as decimal strings, never floats
    const sent = response.request().postDataJSON()
    expect(typeof sent.member_price_per_kg).toBe('string')
    expect(typeof sent.milling_capacity).toBe('number')
    await expect(page.locator('[data-test-subj="toast"]')).toContainText(/Impostazioni operative salvate|Operational settings saved/)
  })

  test('un campo lasciato vuoto non diventa zero', async ({ page }) => {
    await loginAs(page, 'admin')
    const stored = await (await page.request.get('/api/v1/app-settings/')).json()
    await page.goto('/settings')
    const price = page.locator('[data-test-subj="settings-member_price_per_kg"]')
    await expect(page.locator('[data-test-subj="settings-operational-save"]')).toBeEnabled() // loaded
    await expect(price).toHaveValue(String(stored.member_price_per_kg))
    await price.fill('')
    const saveResponse = page.waitForResponse((resp) => resp.url().includes('/api/v1/app-settings/') && resp.request().method() === 'PATCH')
    await page.locator('[data-test-subj="settings-operational-save"]').click()
    expect((await saveResponse).status()).toBe(400)
    // the server's refusal under its field
    await expect(price).toHaveAttribute('aria-invalid', 'true')
    await expect(page.locator('[data-test-subj="settings-operational-error"]')).toBeVisible()
    const after = await (await page.request.get('/api/v1/app-settings/')).json()
    expect(after.member_price_per_kg).toBe(stored.member_price_per_kg)
  })
})

test.describe('Impostazioni: marchio', () => {
  test("un amministratore rinomina il frantoio dalle impostazioni e la barra lo mostra", async ({ page }) => {
    await loginAs(page, 'admin')
    const stored = await (await page.request.get('/api/v1/app-settings/')).json()
    const millName = `Frantoio E2E ${Date.now().toString().slice(-6)}`
    try {
      await page.goto('/settings')
      const name = page.locator('[data-test-subj="admin-mill-name"]')
      await expect(name).toHaveValue(stored.mill_name)
      await name.fill(millName)
      const saved = page.waitForResponse((response) => response.url().includes('/api/v1/app-settings/') && response.request().method() === 'PATCH')
      await page.locator('[data-test-subj="admin-branding-save"]').click()
      expect((await saved).status()).toBe(200)
      await expect(page.locator('[data-test-subj="shell-brand"]')).toContainText(millName)
    } finally {
      const restored = await page.request.patch('/api/v1/app-settings/', { data: { mill_name: stored.mill_name }, headers: await csrfHeaders(page.request) })
      expect(restored.ok(), 'restore the mill name').toBeTruthy()
    }
  })
})

test.describe('Impostazioni: colori del marchio', () => {
  test("un amministratore cambia il primario: il primario scurito per la leggibilità, il salvataggio e il tema che lo usa", async ({ page }) => {
    await loginAs(page, 'admin')
    const stored = await (await page.request.get('/api/v1/app-settings/')).json()
    try {
      await page.goto('/settings')
      const primary = page.locator('[data-test-subj="branding-color-primary"]')
      await primary.fill('#888888')
      await expect(page.locator('[data-test-subj="branding-primary-adjusted"]')).toContainText('#5c5c5c')
      await primary.fill('#7a3e10')
      await expect(page.locator('[data-test-subj="branding-primary-adjusted"]')).toHaveCount(0)
      const saved = page.waitForResponse((response) => response.url().includes('/api/v1/app-settings/') && response.request().method() === 'PATCH')
      await page.locator('[data-test-subj="admin-branding-save"]').click()
      const response = await saved
      expect(response.status()).toBe(200)
      expect(response.request().postDataJSON()).toMatchObject({ brand_color_primary: '#7a3e10' })
      expect((await response.json()).brand_colors).toMatchObject({ primary: '#7a3e10' })
      // the shell reloads the branding and the theme takes the colour
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--mantine-color-brand-6').trim())).toBe('#7a3e10')
    } finally {
      const restored = await page.request.patch('/api/v1/app-settings/', { data: { brand_color_primary: stored.brand_color_primary ?? '' }, headers: await csrfHeaders(page.request) })
      expect(restored.ok(), 'restore the primary colour').toBeTruthy()
    }
  })
})

// H3 – Tara per cassetta: impostando 6,000 l'anteprima della pesata manuale usa 6,000 a cassetta.
// uses manual-weighing-tare-preview (conservato da WP6, vedi spec §5.3 WP4).
test.describe('H3: Tara per cassetta', () => {
  test('H3: tara 6,000 kg a cassetta nella pesata manuale; API ripristina il valore originale', async ({ page }) => {
    await loginAs(page, 'admin')
    const stored = await (await page.request.get('/api/v1/weighing-settings/')).json()
    const originalTare = stored.box_tare_kg

    // Open try BEFORE the change so the restore always runs, even if the save toast fails.
    try {
      await test.step('Set box_tare_kg to 6.000', async () => {
        await page.goto('/settings')
        // Wait for the weighings-settings form to load (save button becomes enabled).
        await expect(page.locator('[data-test-subj="settings-weighing-save"]')).toBeEnabled()
        const tareFld = page.locator('[data-test-subj="settings-box-tare"]')
        await tareFld.fill('6.000')
        const saveResp = page.waitForResponse((r) => r.url().includes('/api/v1/weighing-settings/') && r.request().method() === 'PATCH')
        await page.locator('[data-test-subj="settings-weighing-save"]').click()
        expect((await saveResp).status()).toBe(200)
        await expect(page.locator('[data-test-subj="toast"]')).toContainText(/salvate|saved/i)
      })

      await test.step('Weighing preview uses 6.000 per crate', async () => {
        await page.goto('/weighings')
        // Open the manual weighing flyout.
        await page.locator('[data-test-subj="manual-weighing-open"]').click()
        await page.locator('[data-test-subj="manual-weighing-gross"]').fill('100')
        // The tare preview is a readonly <input>: use toHaveValue (not toContainText).
        // For 100 kg gross, ceil(100/150)=1 crate, tare = 1 × 6.000 = "6.000".
        // toHaveValue also waits for the async settings fetch to complete.
        await expect(page.locator('[data-test-subj="manual-weighing-tare-preview"]'))
          .toHaveValue(/^6\./)
      })
    } finally {
      await test.step('Restore original box_tare_kg via API', async () => {
        const r = await page.request.patch('/api/v1/weighing-settings/', {
          data: { box_tare_kg: originalTare },
          headers: await csrfHeaders(page.request),
        })
        expect(r.ok(), 'restore box_tare_kg').toBeTruthy()
      })
    }
  })
})

// H4 – Office and viewer see only personal preferences on the Settings page.
test.describe('H4: preferenze personali per ufficio e visualizzatore', () => {
  test('H4: un utente ufficio non vede la sezione del frantoio né fa PATCH a /app-settings/', async ({ page }) => {
    await loginAs(page, 'office')
    const patches = []
    page.on('request', (req) => {
      if (req.method() === 'PATCH' && req.url().includes('/api/v1/app-settings/')) patches.push(req.url())
    })
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: /Impostazioni|Settings/i }).first()).toBeVisible()
    // The operational section (frantoio settings) must not appear.
    await expect(page.locator('[data-test-subj="settings-operational-save"]')).toHaveCount(0)
    // No PATCH was triggered just by opening the page.
    expect(patches).toEqual([])
  })

  test('H4: un visualizzatore non vede la sezione del frantoio né fa PATCH a /app-settings/', async ({ page }) => {
    await loginAs(page, 'viewer')
    const patches = []
    page.on('request', (req) => {
      if (req.method() === 'PATCH' && req.url().includes('/api/v1/app-settings/')) patches.push(req.url())
    })
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: /Impostazioni|Settings/i }).first()).toBeVisible()
    await expect(page.locator('[data-test-subj="settings-operational-save"]')).toHaveCount(0)
    expect(patches).toEqual([])
  })
})

// E8 – Undo of weighing and operational settings.
test.describe('E8: undo delle impostazioni', () => {
  test('E8: l\'undo delle impostazioni operative ripristina milling_capacity via API', async ({ page }) => {
    await loginAs(page, 'admin')
    const stored = await (await page.request.get('/api/v1/app-settings/')).json()
    const originalCapacity = stored.milling_capacity

    // Open try BEFORE the change so the restore always runs, even if the save toast fails.
    try {
      await test.step('Change milling_capacity', async () => {
        await page.goto('/settings')
        await expect(page.locator('[data-test-subj="settings-operational-save"]')).toBeEnabled()
        const capacityFld = page.locator('[data-test-subj="settings-milling_capacity"]')
        const newCapacity = originalCapacity === 1 ? 2 : 1
        await capacityFld.fill(String(newCapacity))
        const saveResp = page.waitForResponse((r) => r.url().includes('/api/v1/app-settings/') && r.request().method() === 'PATCH')
        await page.locator('[data-test-subj="settings-operational-save"]').click()
        expect((await saveResp).status()).toBe(200)
        await expect(page.locator('[data-test-subj="toast"]')).toContainText(/salvate|saved/i)
      })

      await test.step('Undo restores the previous milling_capacity', async () => {
        const undoBtn = page.locator('[data-test-subj="undo-button"]')
        await expect(undoBtn).toBeEnabled()
        // Filter to the specific PATCH that undo fires on app-settings.
        const undoResp = page.waitForResponse((r) => r.url().includes('/api/v1/app-settings/') && r.request().method() === 'PATCH')
        await undoBtn.click()
        await undoResp
        const after = await (await page.request.get('/api/v1/app-settings/')).json()
        expect(after.milling_capacity).toBe(originalCapacity)
      })
    } finally {
      // Ensure the capacity is always restored even if the undo assertion fails.
      await page.request.patch('/api/v1/app-settings/', {
        data: { milling_capacity: originalCapacity },
        headers: await csrfHeaders(page.request),
      })
    }
  })
})

// Moved unchanged from public-access.spec.js in WP0 (fase-2-ux-offline.md): it starts without
// a session, as it did there, and logs in by itself.
test.describe('Impostazioni: layout', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('settings page can scroll vertically', async ({ page }) => {
    await login(page)
    const suffix = Date.now().toString().slice(-6)
    await createUser(page, {
      username: `settings.admin.${suffix}`,
      password: 'Password123!',
      first_name: 'Settings',
      last_name: 'Admin',
      email: `settings.admin.${suffix}@example.com`,
      role: 'admin',
    })
    await logout(page)
    await login(page, `settings.admin.${suffix}`, 'Password123!')
    await page.goto('/#/settings')
    await expect(page.getByRole('heading', { name: /Impostazioni|Settings/i }).first()).toBeVisible()

    // On a short viewport the settings content must overflow and be scrollable.
    await page.setViewportSize({ width: 1280, height: 480 })
    await page.mouse.move(640, 300)
    await page.mouse.wheel(0, 1500)
    await expect
      .poll(() => page.evaluate(() => Math.max(window.scrollY, document.querySelector('main')?.scrollTop ?? 0)))
      .toBeGreaterThan(0)
  })
})
