const { test, expect } = require('@playwright/test')
const { SEED_USERS, login } = require('./authHelper')
const { authState, ssoLogin } = require('./helpers/sso')

// SSO login against Dex (dev/sso): authorization code with PKCE through the real browser
// redirects. Every test starts without a session (and Dex keeps none of its own).
test.use({ storageState: { cookies: [], origins: [] } })

async function expectNav(page, visible, hidden) {
  for (const label of visible) await expect(page.getByRole('link', { name: label })).toBeVisible()
  for (const label of hidden) await expect(page.getByRole('link', { name: label })).toHaveCount(0)
}

test.describe('SSO login with Dex', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
  })

  test("l'ufficio entra con l'SSO e trova il menu dell'ufficio", async ({ page }) => {
    await test.step('login through Dex', async () => {
      expect((await ssoLogin(page, 'office@oilmill.test')).status()).toBe(302)
    })

    await test.step('lands on the dashboard, with the role of its groups', async () => {
      await expect(page).toHaveURL(/\/dashboard$/)
      expect((await authState(page)).user).toMatchObject({ username: 'sso.office', role: 'office', email: 'office@oilmill.test' })
      await expectNav(
        page,
        [/^Customers$|^Clienti$/i, /^Weighings$|^Pesate$/i, /Active Queue|Coda Attiva/i, /^Settings$|^Impostazioni$/i],
        [/^Users$|^Utenti$/i, /^Administration$|^Configurazione$/i],
      )
    })

    await test.step('the session survives a reload', async () => {
      await page.reload()
      await expect(page).toHaveURL(/\/dashboard$/)
      await expect(page.locator('[data-test-subj="login-sso"]')).toHaveCount(0)
      expect((await authState(page)).authenticated).toBe(true)
    })
  })

  test("il tablet entra con l'SSO sulla sua vista, la coda", async ({ page }) => {
    await ssoLogin(page, 'tablet@oilmill.test')

    await expect(page).toHaveURL(/\/queue$/)
    expect((await authState(page)).user).toMatchObject({ username: 'sso.tablet', role: 'tablet' })
    await expectNav(page, [/Active Queue|Coda Attiva/i, /Tablet View|Vista Tablet/i], [/^Weighings$|^Pesate$/i, /^Stats$|^Statistiche$/i])
  })

  test('chi non è in nessun gruppo mappato viene respinto con un messaggio', async ({ page }) => {
    await ssoLogin(page, 'nogroup@oilmill.test')

    await expect(page.locator('[data-test-subj="login-sso-error"]')).toContainText(/non ha un ruolo|has no role/i)
    await expect(page).not.toHaveURL(/sso_error/) // the code does not stay in the address
    expect((await authState(page)).authenticated).toBe(false)
    await expect(page.locator('[data-test-subj="login-sso"]')).toBeVisible() // free to try again
  })

  test("un'email non verificata non prende mai l'account locale con la stessa email", async ({ page }) => {
    // Dex's unverified@oilmill.test (group oilmill-admin) has the email of the local account
    // e2e.unverified: the unverified email is ignored, as if no account had it (no
    // enumeration), so the person gets a separate account without that email, never that one
    await ssoLogin(page, 'unverified@oilmill.test')

    await expect(page).toHaveURL(/\/dashboard$/)
    await expect(page.locator('[data-test-subj="sso-link-password"]')).toHaveCount(0)
    const state = await authState(page)
    expect(state.user).toMatchObject({ username: 'sso.unverified', role: 'admin', email: '' })
    expect(state.user.username).not.toBe('e2e.unverified')
    const pending = await page.request.get('/api/v1/auth/oidc/pending-link/')
    expect(await pending.json()).toEqual({ pending: false })
    // the local account keeps its email and its role (the new admin account can read it)
    const users = await (await page.request.get('/api/v1/users/')).json()
    expect(users.find((user) => user.username === 'e2e.unverified')).toMatchObject({ email: 'unverified@oilmill.test', role: 'viewer' })
  })

  test("l'accesso con utente e password resta possibile accanto all'SSO", async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('[data-test-subj="login-sso"]')).toBeVisible()

    await login(page, SEED_USERS.office.username, SEED_USERS.office.password)

    expect((await authState(page)).user).toMatchObject({ username: SEED_USERS.office.username, role: 'office' })
  })
})
