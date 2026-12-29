/**
 * PWA manifest, icons and cache-control headers.
 *
 * Spec §4.2, §4.3, §6.3.  Criteria §1, §11.
 *
 * These tests run against the production nginx build behind Caddy (https://pwa.e2e).
 * They make direct HTTP requests and do not need a logged-in browser.
 */
const { test, expect } = require('@playwright/test')

test.describe('Manifest', () => {
  test('GET /manifest.webmanifest → 200, application/manifest+json, no-cache', async ({ request }) => {
    const response = await request.get('/manifest.webmanifest')
    expect(response.status(), 'manifest HTTP status').toBe(200)
    const contentType = response.headers()['content-type'] ?? ''
    expect(contentType, 'manifest content-type').toContain('application/manifest+json')
    const cacheControl = response.headers()['cache-control'] ?? ''
    expect(cacheControl, 'manifest cache-control').toMatch(/no-cache/i)
  })

  test('manifest has required PWA fields', async ({ request }) => {
    await test.step('fetch manifest', async () => {
      const response = await request.get('/manifest.webmanifest')
      const manifest = await response.json()

      await test.step('identity fields', () => {
        expect(manifest.name, 'manifest.name').toBeTruthy()
        expect(manifest.short_name, 'manifest.short_name').toBeTruthy()
        expect(manifest.id, 'manifest.id').toBe('/')
        expect(manifest.start_url, 'manifest.start_url').toBe('/')
        expect(manifest.scope, 'manifest.scope').toBe('/')
        expect(manifest.display, 'manifest.display').toBe('standalone')
      })

      await test.step('icons', () => {
        expect(Array.isArray(manifest.icons) && manifest.icons.length > 0, 'manifest.icons present').toBe(true)
        const icon192 = manifest.icons.find((i) => i.sizes === '192x192')
        expect(icon192, 'icon 192x192').toBeTruthy()
        const icon512 = manifest.icons.find((i) => i.sizes === '512x512')
        expect(icon512, 'icon 512x512').toBeTruthy()
        const maskable = manifest.icons.find((i) => i.purpose === 'maskable')
        expect(maskable, 'maskable icon').toBeTruthy()
      })

      await test.step('theme colors', () => {
        expect(manifest.theme_color, 'theme_color').toBeTruthy()
        expect(manifest.background_color, 'background_color').toBeTruthy()
      })

      await test.step('shortcuts', () => {
        expect(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length > 0, 'shortcuts').toBe(true)
      })
    })
  })
})

test.describe('Icons', () => {
  for (const path of ['/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-192.png']) {
    test(`GET ${path} → 200`, async ({ request }) => {
      const response = await request.get(path)
      expect(response.status(), `${path} status`).toBe(200)
      const contentType = response.headers()['content-type'] ?? ''
      expect(contentType, `${path} content-type`).toContain('image/png')
    })
  }
})

test.describe('Cache headers', () => {
  test('GET /index.html → no-cache', async ({ request }) => {
    const response = await request.get('/index.html')
    expect(response.status()).toBe(200)
    expect(response.headers()['cache-control'] ?? '').toMatch(/no-cache/i)
  })

  test('GET /sw.js → no-cache', async ({ request }) => {
    const response = await request.get('/sw.js')
    expect(response.status()).toBe(200)
    expect(response.headers()['cache-control'] ?? '').toMatch(/no-cache/i)
  })

  test('GET /manifest.webmanifest → no-cache', async ({ request }) => {
    const response = await request.get('/manifest.webmanifest')
    expect(response.status()).toBe(200)
    expect(response.headers()['cache-control'] ?? '').toMatch(/no-cache/i)
  })

  test('assets have immutable cache', async ({ request }) => {
    // Find an asset URL from the HTML source.
    const html = await (await request.get('/index.html')).text()
    const assetMatch = html.match(/src="(\/assets\/[^"]+\.js)"/)
    if (!assetMatch) {
      // The build may not have assets exposed in HTML yet; skip gracefully.
      test.skip(true, 'no /assets/*.js found in /index.html')
      return
    }
    const assetUrl = assetMatch[1]
    const response = await request.get(assetUrl)
    expect(response.status(), `${assetUrl} status`).toBe(200)
    const cc = response.headers()['cache-control'] ?? ''
    expect(cc, `${assetUrl} cache-control`).toMatch(/immutable/i)
    expect(cc, `${assetUrl} max-age`).toMatch(/max-age=\d+/)
  })
})
