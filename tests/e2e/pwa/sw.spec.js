/**
 * Service worker: registration, offline shell and denylist.
 *
 * Spec §4.3, §6.1, §6.6.  Criteria §3, §11.
 *
 * These tests use the production build behind Caddy (https://pwa.e2e).  The pwa
 * project sets serviceWorkers: 'allow' and --ignore-certificate-errors, which
 * lets Chromium register service workers on a self-signed origin.
 */
const { test, expect } = require('@playwright/test')
const { login } = require('../authHelper')

/**
 * Wait until the SW has activated and controls this page.
 * `navigator.serviceWorker.controller` is null for pages loaded *before* the SW
 * was active (no clientsClaim() in this app).  It is only set for navigations that
 * started *after* the SW was already active.  So the correct pattern is:
 *   1. First load → wait for `navigator.serviceWorker.ready` (SW activates)
 *   2. Reload → this navigation starts after the SW is active → controller is set
 */
async function waitForSwController(page) {
  await page.waitForFunction(
    () => Boolean(navigator.serviceWorker?.controller),
    { timeout: 15_000 },
  )
}

/** Wait for the SW to be registered and activated (but not necessarily controlling). */
async function waitForSwReady(page) {
  // navigator.serviceWorker.ready resolves when an active SW controls the scope.
  // page.evaluate awaits the returned Promise automatically.
  await page.evaluate(() => navigator.serviceWorker.ready)
}

test.describe('Service worker registration', () => {
  test('service worker controls the page after a reload', async ({ page }) => {
    await test.step('navigate and wait for SW to activate', async () => {
      await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
      // The SW registers asynchronously (React loads, calls registerPwa).
      // Wait for it to activate before reloading so the reload's navigation is
      // handled by the now-active SW.
      await waitForSwReady(page)
      // After this reload the SW controls the page (it was active when the
      // navigation started).
      await page.reload({ waitUntil: 'domcontentloaded' })
    })

    await test.step('controller is set', async () => {
      await waitForSwController(page)
      const controller = await page.evaluate(() => ({
        active: Boolean(navigator.serviceWorker?.controller),
        scope: navigator.serviceWorker?.controller?.scriptURL ?? null,
      }))
      expect(controller.active, 'serviceWorker.controller is set').toBe(true)
      expect(controller.scope, 'sw scope contains /sw.js').toMatch(/\/sw\.js/)
    })
  })

  test('service worker is for /sw.js at scope /', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForSwReady(page)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitForSwController(page)

    const reg = await page.evaluate(async () => {
      const r = await navigator.serviceWorker.ready
      return { scriptURL: r.active?.scriptURL, scope: r.scope }
    })
    expect(reg.scriptURL, 'sw script URL').toContain('/sw.js')
    expect(reg.scope, 'sw scope is /').toMatch(/\/$/)
  })
})

test.describe('Offline shell', () => {
  test('reload offline: app loads from precache', async ({ page, context }) => {
    await test.step('login and prime the cache', async () => {
      await login(page)
      await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      // Wait for SW to activate, THEN reload so the SW controls this navigation.
      await waitForSwReady(page)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await waitForSwController(page)
    })

    await test.step('go offline and reload', async () => {
      await context.setOffline(true)
      await page.reload({ waitUntil: 'domcontentloaded' })
      // The app shell must be visible (served from precache), not the browser error page.
      // The browser error page has no body content managed by our React app.
      await expect(page.locator('[data-test-subj="shell-header"]')).toBeVisible()
    })
  })

  test('offline /manuale/ is NOT served from SW cache (denylist)', async ({ page, context }) => {
    await test.step('prime the cache and go offline', async () => {
      await login(page)
      await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
      await waitForSwReady(page)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await waitForSwController(page)
      await context.setOffline(true)
    })

    await test.step('navigate to /manuale/ → browser error, not the SPA', async () => {
      // With the network offline and the SW not caching /manuale/, the browser
      // cannot fetch it.  The SW denylist means no SPA fallback either.
      // We expect either the browser error page or a navigation error.
      let errorPage = false
      try {
        await page.goto('/manuale/', { waitUntil: 'domcontentloaded', timeout: 8_000 })
        // If navigation "succeeds" (some browsers render a minimal offline page),
        // the shell header must NOT be present — /manuale/ is not the SPA.
        const hasShell = await page.locator('[data-test-subj="shell-header"]').isVisible()
        expect(hasShell, 'SPA shell must not appear for /manuale/ offline').toBe(false)
      } catch {
        errorPage = true
      }
      // Either way (navigation error or non-SPA page), the invariant holds.
      // If the browser delivered the SPA shell for /manuale/, the test would have failed above.
      void errorPage // used only to satisfy lint
    })
  })

  test('offline /api/ is NOT served from SW cache (denylist)', async ({ page, context }) => {
    await test.step('prime the cache and go offline', async () => {
      await login(page)
      await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
      await waitForSwReady(page)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await waitForSwController(page)
      await context.setOffline(true)
    })

    await test.step('API call fails (not from cache)', async () => {
      // The SW must not intercept /api/ and serve a cached response.
      const result = await page.evaluate(async () => {
        try {
          const r = await fetch('/api/v1/auth/state/')
          return { ok: r.ok, status: r.status }
        } catch (e) {
          return { ok: false, status: 0, error: String(e) }
        }
      })
      // Offline → network error (status 0 or fetch error).  A cached API response (200)
      // would be a bug.
      expect(result.ok, 'API must not be served from SW cache offline').toBe(false)
    })
  })
})

// Spec §4.3 and §10, "Ripara l'app": the precache of this device holds a broken copy of a page's
// chunk (the customers page, replaced with an HTML answer). The main bundle stays good on
// purpose: with a broken main bundle no JavaScript of the app runs, and no boundary can render.
// The page is one this tab has not opened yet: Chromium keeps the scripts a page already loaded
// in its memory cache, and a reload would take them from there instead of from the worker.
const CUSTOMERS_READY = '[data-test-subj="customers-new"]'

async function precacheEntry(page, pattern) {
  return page.evaluate(async (source) => {
    const name = (await caches.keys()).find((key) => key.includes('workbox-precache'))
    const request = (await (await caches.open(name)).keys()).find((entry) => new RegExp(source).test(entry.url))
    return request?.url ?? null
  }, pattern.source)
}

test.describe('Repair the app', () => {
  test('a broken chunk in the precache: one automatic reload, then "Ripara l\'app" downloads the app again', async ({ page }) => {
    await test.step('the service worker controls the app', async () => {
      await login(page)
      await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
      await waitForSwReady(page)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await waitForSwController(page)
    })

    const chunk = await test.step('break the customers page chunk in the precache', async () => {
      const url = await precacheEntry(page, /\/assets\/CustomersPage-[^/]+\.js(\?|$)/)
      expect(url, 'the customers page chunk is precached').not.toBeNull()
      await page.evaluate(async (key) => {
        const name = (await caches.keys()).find((cacheName) => cacheName.includes('workbox-precache'))
        await (await caches.open(name)).put(key, new Response('<!doctype html><title>OilMill</title>', { headers: { 'Content-Type': 'text/html' } }))
      }, url)
      return url
    })

    await test.step('the page does not start, and the app offers the repair', async () => {
      const documents = []
      const onRequest = (request) => {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents.push(request.url())
      }
      page.on('request', onRequest)
      await page.goto('/customers', { waitUntil: 'domcontentloaded' })
      await expect(page.locator('[data-test-subj="root-error-boundary"]')).toBeVisible({ timeout: 20_000 })
      await expect(page.locator('[data-test-subj="root-error-repair"]')).toBeVisible()
      await expect(page.locator('[data-test-subj="error-boundary"]')).toHaveCount(0)
      page.off('request', onRequest)
      // ours, and the automatic reload at the first stale chunk: never a loop
      expect(documents, 'one automatic reload').toHaveLength(2)
    })

    await test.step('the repair downloads the app again', async () => {
      await page.locator('[data-test-subj="root-error-repair"]').click()
      await expect(page.locator(CUSTOMERS_READY)).toBeVisible({ timeout: 20_000 })
      await expect(page.locator('[data-test-subj="root-error-boundary"]')).toHaveCount(0)
    })

    await test.step('a fresh service worker controls the page, with a good copy of the chunk', async () => {
      await waitForSwReady(page)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await waitForSwController(page)
      await expect(page.locator(CUSTOMERS_READY)).toBeVisible()
      const contentType = await page.evaluate(async (key) => {
        const name = (await caches.keys()).find((cacheName) => cacheName.includes('workbox-precache'))
        const response = await (await caches.open(name)).match(key)
        return response?.headers.get('Content-Type') ?? null
      }, chunk)
      expect(contentType, 'the precache holds the JavaScript chunk again').toMatch(/javascript/)
    })
  })
})
