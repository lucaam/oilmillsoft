/**
 * Auth setup for the "pwa" Playwright project.  The standard global.setup.js writes
 * .auth/ files for http://web-ui:5176; this setup writes pwa-* files for
 * https://pwa.e2e, which the pwa project uses as its storageState.
 *
 * Run as a dependency of the "pwa" project (playwright.config.js).
 */
const fs = require('fs')
const path = require('path')
const { test: setup, expect } = require('@playwright/test')
const { apiLogin, ADMIN, SEED_USERS } = require('../authHelper')

const AUTH_DIR = path.join(__dirname, '..', '.auth')

// Wait for the HTTPS stack to be ready (Caddy + web-ui-prod + backend).
// A longer timeout is needed because web-ui-prod must compile icons and the prod
// build may still be starting when this test runs.
setup('pwa: stack reachable via HTTPS', async ({ page }) => {
  setup.setTimeout(180_000)
  await expect
    .poll(
      async () => {
        try {
          return (await page.request.get('/api/v1/auth/state/')).status()
        } catch {
          return 0
        }
      },
      { timeout: 150_000, intervals: [2_000] },
    )
    .toBe(200)
})

// Authenticate the superuser (same credentials as global.setup.js, but for https://pwa.e2e).
setup('pwa: authenticate superuser', async ({ page }) => {
  fs.mkdirSync(AUTH_DIR, { recursive: true })
  await apiLogin(page.request, ADMIN.username, ADMIN.password)
  await page.context().storageState({ path: path.join(AUTH_DIR, 'pwa-superuser.json') })
})

// One pwa-* storage state per seeded role.
for (const [role, user] of Object.entries(SEED_USERS)) {
  setup(`pwa: authenticate seeded role: ${role}`, async ({ page }) => {
    fs.mkdirSync(AUTH_DIR, { recursive: true })
    await apiLogin(page.request, user.username, user.password)
    await page.context().storageState({ path: path.join(AUTH_DIR, `pwa-${role}.json`) })
  })
}
