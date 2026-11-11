const { test, expect } = require('@playwright/test')
const fs = require('fs')
const path = require('path')
const { login, logout, createUser } = require('./authHelper')

const logoPath = path.join(__dirname, 'fixtures', 'mill-logo.svg')

test.describe('Branding and QR flows', () => {
  test('admin can customize mill branding and public pages show local QR codes', async ({ page }) => {
    const suffix = Date.now().toString().slice(-6)
    const adminUser = `brand.admin.${suffix}`
    const millName = `Frantoio Test ${suffix}`

    await login(page)
    await createUser(page, {
      username: adminUser,
      password: 'Password123!',
      first_name: 'Brand',
      last_name: 'Admin',
      email: `${adminUser}@example.com`,
      role: 'admin',
    })

    await logout(page)
    await login(page, adminUser, 'Password123!')

    await test.step('Update branding in settings', async () => {
      await page.goto('/#/settings', { waitUntil: 'networkidle' })
      await page.request.get('/api/v1/auth/state/')
      const cookies = await page.context().cookies()
      const csrf = cookies.find((cookie) => cookie.name === 'csrftoken')?.value
      const response = await page.request.patch('/api/v1/app-settings/', {
        // Only branding fields: a partial PATCH must not reset operational settings (prices etc.).
        multipart: {
          mill_name: millName,
          mill_logo: {
            name: 'mill-logo.svg',
            mimeType: 'image/svg+xml',
            buffer: fs.readFileSync(logoPath),
          },
        },
        headers: csrf ? { 'X-CSRFToken': csrf } : undefined,
      })
      expect(response.ok()).toBeTruthy()
      await page.reload({ waitUntil: 'networkidle' })
      await expect(page.locator('.euiHeaderLogo')).toContainText(millName)
    })

    await test.step('Public queue shows branding and visible local QR images', async () => {
      await page.goto('/#/public_queue')
      await expect(page.locator('body')).toContainText(millName)
      // The E2E seed always contains a ticket ready for pickup (Zoë Ünal, #3).
      const qrImage = page.locator('img[alt*="QR ticket"]').first()
      await expect(qrImage).toBeVisible()
      await expect(qrImage).toHaveAttribute('src', /\/api\/v1\/public-weighings\/\d+\/qr\//)
    })

    await test.step('Public weighing page is accessible for a seeded weighing', async () => {
      const response = await page.request.get('/api/v1/weighings/?page_size=1')
      expect(response.ok()).toBeTruthy()
      const data = await response.json()
      const weighing = (Array.isArray(data) ? data : data.results)[0]
      expect(weighing?.id).toBeTruthy()
      await page.goto(`/public/weighing?weighing_id=${weighing.id}`)
      await expect(page.locator('body')).toContainText(/Scheda pubblica pesata|public/i)
      await expect(page.locator('body')).toContainText(/Netto|Tara/i)
    })
  })

  test.fixme('i QR e i link pubblici usano l\'host pubblico, non quello interno del backend', async ({ page }) => {
    // Audit C5: build_absolute_uri behind the Vite proxy yields http://backend:8010/... (Phase 1 steps 12 and 16).
    await page.goto('/public_queue')
    const src = await page.locator('img[alt*="QR ticket"]').first().getAttribute('src')
    expect(new URL(src, page.url()).origin).toBe(new URL(page.url()).origin)
  })
})
