const { test, expect } = require('@playwright/test')
const fs = require('fs')
const path = require('path')
const { login, logout, createUser } = require('./authHelper')

// Raster only: SVG/HTML logos are rejected by the backend (they could run script).
const logoPath = path.join(__dirname, 'fixtures', 'mill-logo.png')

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
            name: 'mill-logo.png',
            mimeType: 'image/png',
            buffer: fs.readFileSync(logoPath),
          },
        },
        headers: csrf ? { 'X-CSRFToken': csrf } : undefined,
      })
      expect(response.ok()).toBeTruthy()
      await page.reload({ waitUntil: 'networkidle' })
      await expect(page.locator('[data-test-subj="shell-brand"]')).toContainText(millName)
    })

    await test.step('Public queue shows branding and visible local QR images', async () => {
      await page.goto('/#/public_queue')
      await expect(page.locator('body')).toContainText(millName)
      // The E2E seed always contains a ticket ready for pickup (Zoë Ünal, #3).
      const qrImage = page.locator('[data-test-subj="public-ticket-qr"]').first()
      await expect(qrImage).toBeVisible()
      await expect(qrImage).toHaveAttribute('src', /\/api\/v1\/public\/links\/[\w-]{20,}\/qr\//)
    })

    await test.step('Public weighing page opens from the QR token link', async () => {
      const queue = await (await page.request.get('/api/v1/public-queue/')).json()
      const token = queue.queue.find((ticket) => ticket.public_token)?.public_token
      expect(token).toBeTruthy()
      await page.goto(`/public/weighing?t=${token}`)
      await expect(page.locator('body')).toContainText(/Scheda pubblica della pesata|Public weighing sheet/)
      // the stats' labels and the kilos formatted for people
      await expect(page.getByText(/^(Netto|Net)$/).first()).toBeVisible()
      await expect(page.getByText(/^(Tara|Tare)$/).first()).toBeVisible()
      await expect(page.locator('body')).toContainText(/\d kg/)
    })
  })

  test('i link pubblici e il logo usano l\'host della pagina, non quello interno del backend', async ({ page }) => {
    // Audit C5: behind the proxy build_absolute_uri produced http://backend:8010/... links.
    await page.goto('/public_queue')
    const payload = await (await page.request.get('/api/v1/public-queue/')).json()
    const origin = new URL(page.url()).origin
    const links = payload.queue.flatMap((ticket) => [ticket.public_unlock_url, ticket.public_weighing_url]).filter(Boolean)
    expect(links.length).toBeGreaterThan(0)
    for (const link of links) expect(new URL(link).origin).toBe(origin)
  })
})
