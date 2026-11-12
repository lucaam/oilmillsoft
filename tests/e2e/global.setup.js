const fs = require('fs')
const path = require('path')
const { test: setup, expect } = require('@playwright/test')
const { apiLogin, ADMIN, SEED_USERS } = require('./authHelper')

const AUTH_DIR = path.join(__dirname, '.auth')

setup('stack is reachable through the web-ui proxy', async ({ request }) => {
  setup.setTimeout(150_000) // Vite may still be starting: the poll below waits up to 120 s
  await expect
    .poll(async () => {
      try {
        return (await request.get('/api/v1/auth/state/')).status()
      } catch {
        return 0
      }
    }, { timeout: 120_000, intervals: [1_000] })
    .toBe(200)
})

setup('authenticate the seeded superuser', async ({ page }) => {
  fs.mkdirSync(AUTH_DIR, { recursive: true })
  await apiLogin(page.request, ADMIN.username, ADMIN.password)
  await page.context().storageState({ path: path.join(AUTH_DIR, 'superuser.json') })
})

// One storage state per seeded role: every project can start tests already logged in.
for (const [role, user] of Object.entries(SEED_USERS)) {
  setup(`authenticate seeded role: ${role}`, async ({ page }) => {
    fs.mkdirSync(AUTH_DIR, { recursive: true })
    await apiLogin(page.request, user.username, user.password)
    await page.context().storageState({ path: path.join(AUTH_DIR, `${role}.json`) })
  })
}
