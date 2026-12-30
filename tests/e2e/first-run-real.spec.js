// A2 – First real run on an empty database (E2E_FRESH=1 project "fresh").
// The stack is started without ensure_superuser and seed_e2e, so no human user exists.
// The setup code is passed as OILMILL_E2E_SETUP_CODE by dev/e2e/run.sh.
const { test, expect } = require('@playwright/test')

// No seeded session: the database has no users.
test.use({ storageState: { cookies: [], origins: [] } })

const SETUP_CODE = process.env.OILMILL_E2E_SETUP_CODE

test.describe('Primo avvio reale (DB vuoto)', () => {
  test.beforeAll(() => {
    if (!SETUP_CODE) throw new Error('E2E_FRESH=1 requires OILMILL_E2E_SETUP_CODE to be set')
  })

  test('A2: il primo avvio su DB vuoto richiede il codice e crea il superuser', async ({ page, request }) => {
    await test.step('Navigating to / shows the first-run form', async () => {
      await page.goto('/')
      await expect(page.locator('body')).toContainText(/Primo avvio|First run/i)
    })

    await test.step('A wrong code shows an error and does not create a user', async () => {
      await page.locator('[data-test-subj="login-setup-code"]').fill('XXXX-XXXX-XXXX')
      await page.locator('[data-test-subj="login-first-name"]').fill('Owner')
      await page.locator('[data-test-subj="login-last-name"]').fill('Test')
      await page.locator('[data-test-subj="login-username"]').fill('titolare')
      await page.locator('[data-test-subj="login-password"]').fill('Frantoio-2026!')
      const badResp = page.waitForResponse((r) => r.url().includes('/api/v1/auth/bootstrap-first-user/'))
      await page.locator('[data-test-subj="login-submit"]').click()
      expect((await badResp).status()).toBe(403)
      // The error callout (not the field label) must be visible to prove the UI surfaced the 403.
      await expect(page.locator('[data-test-subj="login-error"]')).toBeVisible()
      // The API confirms no person has been created yet.
      const state = await (await request.get('/api/v1/auth/state/')).json()
      expect(state.has_users).toBe(false)
    })

    await test.step('The correct code creates the superuser and logs in', async () => {
      await page.locator('[data-test-subj="login-setup-code"]').fill(SETUP_CODE)
      const goodResp = page.waitForResponse((r) => r.url().includes('/api/v1/auth/bootstrap-first-user/'))
      await page.locator('[data-test-subj="login-submit"]').click()
      expect((await goodResp).status()).toBe(201)  // bootstrap creates a new user → 201 Created
      // The UI transitions away from the first-run form.
      await expect(page.locator('input[name="username"]')).toHaveCount(0, { timeout: 10_000 })
    })

    await test.step('auth/state confirms a user exists and the session is authenticated', async () => {
      const state = await (await page.request.get('/api/v1/auth/state/')).json()
      expect(state.has_users).toBe(true)
      expect(state.authenticated).toBe(true)
    })

    await test.step('A second bootstrap attempt is refused with 403', async () => {
      const refused = await request.post('/api/v1/auth/bootstrap-first-user/', {
        data: { username: 'intruder', password: 'Frantoio-2026!', setup_code: SETUP_CODE },
      })
      expect(refused.status()).toBe(403)
      // the refusal's stable code (views/auth.py), not its wording, which the copy may change
      expect((await refused.json()).code).toBe('bootstrap_closed')
    })
  })
})
