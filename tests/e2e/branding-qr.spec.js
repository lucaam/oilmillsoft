const { test, expect } = require('@playwright/test')
const fs = require('fs')
const path = require('path')
const { login, logout, createUser } = require('./authHelper')
const { api } = require('./helpers/fase2')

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
      // the partita's own QR, never a receipt's link
      await expect(qrImage).toHaveAttribute('src', /\/api\/v1\/public\/partite\/[^/]+\/qr\//)
    })

    await test.step("The TV's QR opens the page of its partita, which no receipt's PIN or portal accepts", async () => {
      const queue = await (await page.request.get('/api/v1/public-queue/')).json()
      const ticket = queue.queue.find((item) => item.public_token)
      expect(ticket).toBeTruthy()
      expect(ticket.public_qr_url).toBe(`/api/v1/public/partite/${ticket.public_token}/qr/`)
      const qr = await page.request.get(ticket.public_qr_url)
      expect(qr.ok()).toBeTruthy()
      expect(qr.headers()['content-type']).toContain('image/svg+xml')
      // the address the QR encodes
      const target = new URL(ticket.public_weighing_url)
      expect(target.pathname).toBe('/public/partita')
      expect(target.searchParams.get('t')).toBe(ticket.public_token)
      expect((await page.request.get(`/api/v1/public/links/${encodeURIComponent(ticket.public_token)}/`)).status()).toBe(404)

      await page.goto(`${target.pathname}${target.search}`)
      await expect(page.locator('[data-test-subj="public-partita"]')).toContainText(millName)
      await expect(page.locator('[data-test-subj="public-partita-number"]')).toHaveText(`#${ticket.queue_number}`)
      await expect(page.locator('[data-test-subj="public-partita-status"]')).toHaveAttribute('data-status', ticket.status)
      await expect(page.locator('body')).toContainText(ticket.customer.masked)
    })

    await test.step("A receipt's link opens the public weighing page", async () => {
      // the seed prints no receipt: the link the office gives the customer ("Rigenera link pubblico")
      const client = api(page)
      const weighings = await client.getJson('/weighings/?page_size=200')
      const weighing = (weighings.results ?? weighings).find((item) => item.queue_ticket_id)
      expect(weighing, 'a weighing in a partita').toBeTruthy()
      const token = await client.reissuePublicToken(weighing)
      await page.goto(`/public/weighing?t=${token}`)
      await expect(page.locator('body')).toContainText(/Scheda pubblica della pesata|Public weighing sheet/)
      // the stats' labels and the kilos formatted for people
      await expect(page.getByText(/^(Netto di questa pesata|Net of this weighing)$/).first()).toBeVisible()
      await expect(page.getByText(/^(Tara di questa pesata|Tare of this weighing)$/).first()).toBeVisible()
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
