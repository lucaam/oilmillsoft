const path = require('path')
const { test, expect } = require('@playwright/test')
const { csrfHeaders } = require('./authHelper')

const logoPath = path.join(__dirname, 'fixtures', 'mill-logo.png')

// The superuser's Administration page (/#/admin): settings go through the shared API client.
test.describe('Pagina Amministrazione', () => {
  test('la configurazione della bilancia salvata resta dopo il reload', async ({ page }) => {
    const api = page.request
    const original = await (await api.get('/api/v1/admin/scale-config/')).json()
    const port = original.scale_port === 9123 ? '9124' : '9123'
    try {
      await page.goto('/#/admin')
      await page.locator('[data-test-subj="admin-tab-scale"]').click()
      // the radio's test subject is on its wrapper, the input is inside
      await page.locator('[data-test-subj="admin-transport-tcp_listen"] input[type="radio"]').check()
      await page.locator('[data-test-subj="admin-scale-port"]').fill(port)
      await page.locator('[data-test-subj="admin-scale-save"]').click()
      await expect(page.locator('[data-test-subj="toast"]')).toContainText(/Configurazione bilancia salvata|Scale configuration saved/)

      await page.reload()
      await page.locator('[data-test-subj="admin-tab-scale"]').click()
      await expect(page.locator('[data-test-subj="admin-scale-port"]')).toHaveValue(port)
      const saved = await (await api.get('/api/v1/admin/scale-config/')).json()
      expect(saved.scale_port).toBe(Number(port))
      expect(saved.transport_mode).toBe('tcp_listen')
    } finally {
      await api.patch('/api/v1/admin/scale-config/', {
        data: { scale_port: original.scale_port, transport_mode: original.transport_mode },
        headers: await csrfHeaders(api),
      })
    }
  })

  test('il logo caricato dalla pagina compare nella barra e si può togliere', async ({ page }) => {
    // multipart upload through the shared API client (FormData with the CSRF header)
    await page.goto('/#/admin')
    await page.locator('[data-test-subj="admin-mill-logo"]').setInputFiles(logoPath)
    await page.locator('[data-test-subj="admin-branding-save"]').click()
    await expect(page.locator('[data-test-subj="toast"]')).toContainText(/Branding del frantoio aggiornato|Mill branding updated/)
    await expect(page.locator('[data-test-subj="shell-brand"] img')).toHaveAttribute('src', /\/media\/branding\/.+\.png/)
    const stored = await (await page.request.get('/api/v1/app-settings/')).json()
    expect(stored.mill_logo_url).toMatch(/\/media\/branding\/.+\.png/)

    await page.locator('[data-test-subj="admin-remove-logo"]').click()
    await page.locator('[data-test-subj="admin-branding-save"]').click()
    await expect(page.locator('[data-test-subj="shell-brand"] img')).toHaveCount(0)
    const cleared = await (await page.request.get('/api/v1/app-settings/')).json()
    expect(cleared.mill_logo_url || '').toBe('')
  })

  // The E2E stack configures SSO from OILMILL_OIDC_* (dev/e2e/compose.yml): the kill-switch
  // case (SSO off for the installation) is covered by AdminPage.test.jsx.
  test("con l'SSO configurato dall'ambiente la scheda SSO lo dice e salva il ruolo predefinito", async ({ page }) => {
    const api = page.request
    try {
      await page.goto('/#/admin')
      await page.locator('[data-test-subj="admin-tab-sso"]').click()
      // the variables are rendered as code (the <Trans> markup is not printed as text)
      await expect(page.locator('[data-test-subj="sso-managed-by-env"] code')).toHaveText('OILMILL_OIDC_*')
      await expect(page.locator('[data-test-subj="sso-unavailable"]')).toHaveCount(0)
      // settings loaded (this checkbox is disabled only while loading), SSO on; the subject is on
      // the checkbox's wrapper, the input inside
      await expect(page.locator('[data-test-subj="admin-sso-allow-local"] input')).toBeEnabled()
      await expect(page.locator('[data-test-subj="admin-sso-enabled"] input')).toBeEnabled()
      await expect(page.locator('[data-test-subj="admin-sso-enabled"] input')).toBeChecked()
      await expect(page.locator('[data-test-subj="admin-sso-provider-url"]')).toHaveValue('http://sso:5556/dex')
      await expect(page.locator('[data-test-subj="admin-sso-client-secret"]')).toHaveValue('') // write-only

      await page.locator('[data-test-subj="admin-sso-default-role"]').selectOption('viewer')
      await page.locator('[data-test-subj="admin-sso-save"]').click()
      await expect(page.locator('[data-test-subj="toast"]')).toContainText(/Impostazioni SSO salvate|SSO settings saved/)
      await page.reload()
      await page.locator('[data-test-subj="admin-tab-sso"]').click()
      await expect(page.locator('[data-test-subj="admin-sso-default-role"]')).toHaveValue('viewer')
      const stored = await (await api.get('/api/v1/app-settings/')).json()
      expect(stored).toMatchObject({ oidc_default_role: 'viewer', oidc_client_secret_is_set: true, oidc_provider_url: 'http://sso:5556/dex' })
    } finally {
      // the SSO specs need the refusal of people in no mapped group
      const restore = await api.patch('/api/v1/app-settings/', { data: { oidc_default_role: '' }, headers: await csrfHeaders(api) })
      expect(restore.ok()).toBeTruthy()
    }
  })
})
