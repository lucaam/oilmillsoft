const { expect } = require('@playwright/test')

// Dex, the identity provider of the E2E stack (dev/sso/dex.yaml): every user has this
// password, and the groups map to roles through OILMILL_OIDC_ROLE_MAP (docker-compose.e2e.yml).
const DEX_PASSWORD = 'oilmill-sso-dev'

// From the login page through Dex's own form: "Accedi con SSO", then email and password at
// http://sso:5556/dex. Returns the app's callback response, once Dex has sent the browser back.
async function ssoLogin(page, email, password = DEX_PASSWORD) {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.locator('[data-test-subj="login-sso"]').click()
  await expect(page).toHaveURL(/\/dex\/auth\/local\/login/) // one connector: straight to the form
  await page.locator('input[name="login"]').fill(email)
  await page.locator('input[name="password"]').fill(password)
  const callback = page.waitForResponse((response) => response.url().includes('/api/v1/auth/oidc/callback/'))
  await page.locator('#submit-login').click()
  return callback
}

async function authState(page) {
  const response = await page.request.get('/api/v1/auth/state/')
  expect(response.ok()).toBeTruthy()
  return response.json()
}

module.exports = { DEX_PASSWORD, authState, ssoLogin }
