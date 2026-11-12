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
      // the card's test subject is on the radio's wrapper (EuiRadio), the input is inside
      await page.locator('[data-test-subj="admin-transport-tcp_listen"] input[type="radio"]').check()
      await page.locator('[data-test-subj="admin-scale-port"]').fill(port)
      await page.locator('[data-test-subj="admin-scale-save"]').click()
      await expect(page.locator('.euiToast')).toContainText(/Configurazione bilancia salvata|Scale configuration saved/)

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
    await expect(page.locator('.euiToast')).toContainText(/Branding del frantoio aggiornato|Mill branding updated/)
    await expect(page.locator('.euiHeaderLogo img')).toHaveAttribute('src', /\/media\/branding\/.+\.png/)
    const stored = await (await page.request.get('/api/v1/app-settings/')).json()
    expect(stored.mill_logo_url).toMatch(/\/media\/branding\/.+\.png/)

    await page.locator('[data-test-subj="admin-remove-logo"]').click()
    await page.locator('[data-test-subj="admin-branding-save"]').click()
    await expect(page.locator('.euiHeaderLogo img')).toHaveCount(0)
    const cleared = await (await page.request.get('/api/v1/app-settings/')).json()
    expect(cleared.mill_logo_url || '').toBe('')
  })

  test('con SSO spento la scheda SSO lo dice e non permette di attivarlo', async ({ page }) => {
    await page.goto('/#/admin')
    await page.locator('[data-test-subj="admin-tab-sso"]').click()
    // the variable is rendered as code (the <Trans> markup is not printed as text)
    await expect(page.locator('[data-test-subj="sso-unavailable"] code')).toHaveText('OILMILL_OIDC_ENABLED')
    // settings loaded (this switch is disabled only while loading) ...
    await expect(page.locator('[data-test-subj="admin-sso-allow-local"]')).toBeEnabled()
    // ... and the SSO switch stays locked by the kill switch
    await expect(page.locator('[data-test-subj="admin-sso-enabled"]')).toBeDisabled()
  })
})
