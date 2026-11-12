const { test, expect } = require('@playwright/test')

// A fresh installation (no person has an account yet; the devices' service users do not
// count) offers to create the first superuser with the setup code the backend prints at
// startup. The E2E stack already has its superuser: the "fresh" state is simulated on the
// auth state endpoint, the real API is checked to be closed.
test.use({ storageState: { cookies: [], origins: [] } })

test('il primo avvio chiede il codice di configurazione e lo invia con il primo utente', async ({ page }) => {
  await page.route('**/api/v1/auth/state/', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ authenticated: false, has_users: false, oidc_enabled: false, oidc_allow_local_login: true }),
  }))
  let sent = null
  await page.route('**/api/v1/auth/bootstrap-first-user/', (route) => {
    sent = route.request().postDataJSON()
    return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ detail: 'Codice di configurazione non valido.' }) })
  })

  await page.goto('/')
  await expect(page.locator('body')).toContainText(/Primo avvio|First run/)
  await expect(page.locator('body')).toContainText('docker compose logs backend')
  await page.locator('[data-test-subj="login-setup-code"]').fill('3f9a-1c0b-7e2d')
  await page.locator('[data-test-subj="login-first-name"]').fill('Anna')
  await page.locator('[data-test-subj="login-last-name"]').fill('Rossi')
  await page.locator('[data-test-subj="login-username"]').fill('titolare')
  await page.locator('[data-test-subj="login-password"]').fill('Frantoio-2026!')
  await page.locator('[data-test-subj="login-submit"]').click()

  await expect(page.locator('body')).toContainText('Codice di configurazione non valido.')
  expect(sent).toMatchObject({ setup_code: '3f9a-1c0b-7e2d', username: 'titolare', first_name: 'Anna', last_name: 'Rossi' })
})

test('con un account già esistente il primo avvio è chiuso anche con un codice', async ({ request }) => {
  const state = await (await request.get('/api/v1/auth/state/')).json()
  expect(state.has_users).toBe(true)
  const refused = await request.post('/api/v1/auth/bootstrap-first-user/', {
    data: { username: 'intruso', password: 'Frantoio-2026!', setup_code: '0000-0000-0000' },
  })
  expect(refused.status()).toBe(403)
  // refused because people have accounts, not merely because of the code
  expect((await refused.json()).detail).toContain('solo quando non esistono utenti')
})
