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
        multipart: {
          mill_name: millName,
          mill_logo: {
            name: 'mill-logo.svg',
            mimeType: 'image/svg+xml',
            buffer: fs.readFileSync(logoPath),
          },
          milling_due_days: '4',
          milling_capacity: '1',
          expected_weighing_to_queue_minutes: '15',
          expected_queue_to_milling_minutes: '25',
          expected_milling_minutes: '50',
          expected_kg_per_hour: '0',
          expected_kg_per_day: '0',
          member_price_per_kg: '0',
          non_member_price_per_kg: '0',
          audit_history_days: '30',
          auto_enqueue_validated_weighings: 'false',
        },
        headers: csrf ? { 'X-CSRFToken': csrf } : undefined,
      })
      expect(response.ok()).toBeTruthy()
      await page.reload({ waitUntil: 'networkidle' })
      await expect(page.getByPlaceholder('OilMill')).toHaveValue(millName)
    })

    await test.step('Weighings page shows local QR images', async () => {
      await page.goto('/#/weighings')
      const qrImage = page.locator('img[alt*="QR pesata"]').first()
      await expect(qrImage).toBeVisible()
      await expect(qrImage).toHaveAttribute('src', /\/api\/v1\/public-weighings\/\d+\/qr\//)
    })

    await test.step('Public queue shows branding and visible local QR images', async () => {
      await page.goto('/#/public_queue')
      await expect(page.locator('body')).toContainText(millName)
      const qrImage = page.locator('img[alt*="QR ticket"]').first()
      await expect(qrImage).toBeVisible()
      await expect(qrImage).toHaveAttribute('src', /\/api\/v1\/public-weighings\/\d+\/qr\//)
    })

    await test.step('Public weighing page is accessible for a seeded weighing', async () => {
      await page.goto('/#/weighings')
      const qrSrc = await page.locator('img[alt*="QR pesata"]').first().getAttribute('src')
      const match = qrSrc && qrSrc.match(/public-weighings\/(\d+)\/qr\//)
      expect(match).toBeTruthy()
      await page.goto(`/public/weighing?weighing_id=${match[1]}`)
      await expect(page.locator('body')).toContainText(/Scheda pubblica pesata|public/i)
      await expect(page.locator('body')).toContainText(/Netto|Tara/i)
    })
  })
})
