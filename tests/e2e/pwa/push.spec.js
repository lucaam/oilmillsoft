/**
 * Web push: subscription, test delivery, real events, CDP delivery and install dialog.
 *
 * Spec §4.4, §4.5, §5, §6.4–6.9.  Criteria §2, §5–7, §9.
 *
 * Infrastructure:
 *   push-sink  fake push endpoint on http://push-sink:9999 (accessible from the
 *              Playwright container on the same Docker network).  Records every POST;
 *              GET /log returns the list; DELETE /log clears it.
 *   VAPID      fixed test-only keys in dev/e2e/pwa.compose.yml (backend + worker).
 *
 * PushManager is mocked with addInitScript so the browser subscribes to push-sink
 * instead of a real push service.  The endpoint URL encodes a unique path per test.
 *
 * Push prompt (pwa-push-prompt): on https://pwa.e2e the prompt can appear 2 s after
 * login if the browser grants notifications.  Tests that need a clean UI dismiss it
 * via localStorage before the first navigation (the shared beforeEach below).
 *
 * Standard projects (chromium, tablet, phone) use http://web-ui:5176 which is NOT a
 * secure context, so pushSupport() returns {reason:'insecure'} there and the prompt
 * never opens.  The standard global.setup.js does not need to be changed.
 *
 * CSRF note: Playwright's standalone `request` fixture and `browser.newContext().request`
 * are Node.js-based, NOT browser-based.  They do not send `Origin` or `Referer` headers.
 * Django's CSRF middleware rejects HTTPS POSTs without those headers.  Every API write
 * in this spec uses `pwaHeaders(ctx)` which wraps `csrfHeaders` with the required
 * Origin and Referer fields.
 */
const { test, expect } = require('@playwright/test')
const { randomBytes, generateKeyPairSync } = require('crypto')
const path = require('path')
const { SEED_USERS, login, loginAs, csrfHeaders, apiLogin } = require('../authHelper')

const PUSH_API = '/api/v1/notifications/push/'
const PUSH_TEST_API = '/api/v1/notifications/push/test/'
const PUSH_SINK = 'http://push-sink:9999'
const AUTH_DIR = path.join(__dirname, '..', '.auth')
const PWA_ORIGIN = 'https://pwa.e2e'

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Generate a real P-256 key pair; return base64url-encoded p256dh (65-byte public key) and 16-byte auth. */
function makeSubscriptionKeys() {
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const spki = publicKey.export({ type: 'spki', format: 'der' })
  // Uncompressed public key: 0x04 || x || y = last 65 bytes of DER SPKI.
  const p256dhBytes = spki.subarray(spki.length - 65)
  const p256dh = p256dhBytes.toString('base64url')
  const auth = randomBytes(16).toString('base64url')
  return { p256dh, auth }
}

/** Unique push endpoint (path includes a random suffix to avoid log collisions across tests). */
function uniqueEndpoint(label) {
  const suffix = randomBytes(8).toString('hex')
  return `${PUSH_SINK}/push/${label}-${suffix}`
}

/**
 * CSRF + Origin headers for HTTPS API calls.
 *
 * Playwright's standalone `request` fixture is Node.js-based and does NOT send browser
 * headers such as `Origin`.  Django's CSRF middleware rejects HTTPS POST/PATCH/DELETE
 * without an `Origin` or `Referer` header.  This wrapper adds both so that all write
 * requests pass the CSRF check.
 */
async function pwaHeaders(requestCtx) {
  return csrfHeaders(requestCtx, PWA_ORIGIN)
}

/**
 * PushManager mock injected via addInitScript.
 * - subscribe()       creates the fake subscription and persists it in localStorage.
 * - getSubscription() returns the fake subscription (from memory or localStorage).
 * This lets the subscription survive page reloads / logout+login in the same context.
 *
 * Usage:
 *   await page.addInitScript(PUSH_MANAGER_MOCK, { endpoint, p256dh, auth })
 */
const PUSH_MANAGER_MOCK = ({ endpoint, p256dh, auth }) => {
  const LS_KEY = '__e2e_pwa_sub'

  function buildSub(ep, pk, at) {
    return {
      endpoint: ep,
      expirationTime: null,
      options: { userVisibleOnly: true, applicationServerKey: null },
      toJSON: () => ({ endpoint: ep, keys: { p256dh: pk, auth: at }, expirationTime: null }),
      unsubscribe: async () => { window.__fakePwaSub = null; try { localStorage.removeItem(LS_KEY) } catch { /**/ } return true },
      getKey(name) {
        const dec = (s) => {
          const pad = '='.repeat((4 - (s.length % 4)) % 4)
          const b = (s + pad).replace(/-/g, '+').replace(/_/g, '/')
          return Uint8Array.from(atob(b), (c) => c.charCodeAt(0)).buffer
        }
        if (name === 'p256dh') return dec(pk)
        if (name === 'auth') return dec(at)
        return null
      },
    }
  }

  // Restore from localStorage so the subscription survives page reloads.
  try {
    const stored = localStorage.getItem(LS_KEY)
    if (stored) {
      const s = JSON.parse(stored)
      window.__fakePwaSub = buildSub(s.endpoint, s.p256dh, s.auth)
    } else {
      window.__fakePwaSub = null
    }
  } catch { window.__fakePwaSub = null }

  PushManager.prototype.subscribe = async function () {
    const sub = buildSub(endpoint, p256dh, auth)
    window.__fakePwaSub = sub
    try { localStorage.setItem(LS_KEY, JSON.stringify({ endpoint, p256dh, auth })) } catch { /**/ }
    return sub
  }
  PushManager.prototype.getSubscription = async function () {
    return window.__fakePwaSub ?? null
  }
}

/**
 * Wait for at least `minCount` push-sink entries whose `path` matches `endpointPath`.
 * Returns the matching entries.
 */
async function pollPushSink(request, endpointPath, { minCount = 1, timeoutMs = 20_000 } = {}) {
  let entries = []
  await expect.poll(
    async () => {
      const resp = await request.get(`${PUSH_SINK}/log`)
      const log = await resp.json()
      entries = log.filter((e) => e.path === endpointPath)
      return entries.length
    },
    { timeout: timeoutMs, intervals: [1_000] },
  ).toBeGreaterThanOrEqual(minCount)
  return entries
}

/**
 * Open the notification panel and expand the preferences accordion.
 * Returns after pwa-push-card becomes visible.
 */
async function openPushCard(page) {
  await page.getByTestId('shell-notifications').click()
  await expect(page.getByTestId('notifications-panel')).toBeVisible()
  await page.getByTestId('notifications-preferences').click()
  await expect(page.getByTestId('pwa-push-card')).toBeVisible()
}

/** Wait for the SW to be registered and activated (but not necessarily controlling). */
async function waitForSwReady(page) {
  await page.evaluate(() => navigator.serviceWorker.ready)
}

// ─── Shared setup ────────────────────────────────────────────────────────────

test.beforeEach(async ({ request, page }) => {
  // Clear the push-sink log before every test.
  await request.delete(`${PUSH_SINK}/log`)

  // Dismiss the push prompt so it does not cover the UI.
  // addInitScript runs before every navigation in this page.
  await page.addInitScript(() => {
    try { window.localStorage.setItem('oilmill-push-prompt', 'answered') } catch { /**/ }
  })
})

// ─── Enable push with mocked PushManager ─────────────────────────────────────

test.describe('Push subscription (UI flow)', () => {
  test('enable push: subscription row is created on the server', async ({ page, context, request }) => {
    const endpoint = uniqueEndpoint('enable')
    const { p256dh, auth } = makeSubscriptionKeys()
    const endpointPath = new URL(endpoint).pathname

    // the real permission (full Chromium: playwright.config.js PWA_BROWSER)
    await context.grantPermissions(['notifications'], { origin: PWA_ORIGIN })
    await page.addInitScript(PUSH_MANAGER_MOCK, { endpoint, p256dh, auth })

    await test.step('navigate and open push card', async () => {
      await page.goto('/settings', { waitUntil: 'domcontentloaded' })
      await openPushCard(page)
    })

    await test.step('initial state is off', async () => {
      await expect(page.getByTestId('pwa-push-status')).toHaveAttribute('data-state', 'off')
    })

    await test.step('click enable', async () => {
      await page.getByTestId('pwa-push-enable').click()
      await expect(page.getByTestId('pwa-push-status')).toHaveAttribute('data-state', 'on', { timeout: 10_000 })
    })

    await test.step('verify persistence: status is on after reload', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await openPushCard(page)
      await expect(page.getByTestId('pwa-push-status')).toHaveAttribute('data-state', 'on', { timeout: 10_000 })
    })

    // GET /push/ should include push_events (array of event-type strings).
    await test.step('GET push API returns push_events as a string array', async () => {
      const resp = await request.get(PUSH_API)
      expect(resp.ok()).toBe(true)
      const data = await resp.json()
      expect(Array.isArray(data.push_events), 'push_events is array').toBe(true)
      // Admin has at least one event type configured by default.
      expect(data.push_events.length, 'push_events non-empty for admin').toBeGreaterThan(0)
    })

    // Also verify the endpoint exists on the server by confirming DELETE works.
    const headers = await pwaHeaders(request)
    const del = await request.delete(PUSH_API, { data: { endpoint }, headers })
    expect(del.status(), 'DELETE of registered endpoint → 204').toBe(204)

    // No push to sink yet.
    const log = await (await request.get(`${PUSH_SINK}/log`)).json()
    expect(log.filter((e) => e.path === endpointPath)).toHaveLength(0)
  })

  test('send test push → push-sink receives a POST with VAPID auth and aes128gcm', async ({ page, context, request }) => {
    const endpoint = uniqueEndpoint('testpush')
    const { p256dh, auth } = makeSubscriptionKeys()
    const endpointPath = new URL(endpoint).pathname

    await context.grantPermissions(['notifications'], { origin: PWA_ORIGIN })
    await page.addInitScript(PUSH_MANAGER_MOCK, { endpoint, p256dh, auth })

    await test.step('enable push via UI', async () => {
      await page.goto('/settings', { waitUntil: 'domcontentloaded' })
      await openPushCard(page)
      await page.getByTestId('pwa-push-enable').click()
      await expect(page.getByTestId('pwa-push-status')).toHaveAttribute('data-state', 'on', { timeout: 10_000 })
    })

    await test.step('click send test push', async () => {
      await page.getByTestId('pwa-push-test').click()
    })

    await test.step('push-sink receives the POST with VAPID auth and aes128gcm', async () => {
      const entries = await pollPushSink(request, endpointPath, { timeoutMs: 15_000 })
      const entry = entries[0]
      expect(entry.authorization, 'Authorization: vapid').toMatch(/^vapid\s/i)
      expect(entry.content_encoding, 'Content-Encoding: aes128gcm').toMatch(/aes128gcm/i)
      expect(entry.body_length, 'encrypted body has content').toBeGreaterThan(0)
    })

    // Cleanup.
    const headers = await pwaHeaders(request)
    await request.delete(PUSH_API, { data: { endpoint }, headers })
  })
})

// ─── Real event (queue.created) ───────────────────────────────────────────────

test.describe('Real event push', () => {
  test('queue.created → push-sink receives notification for subscribed office user', async ({ page, context, request, browser }) => {
    const endpoint = uniqueEndpoint('realevt')
    const { p256dh, auth } = makeSubscriptionKeys()
    const endpointPath = new URL(endpoint).pathname

    // Register the subscription for the OFFICE user via a separate browser context.
    // This way the admin (the actor who creates the ticket) is a different user.
    const officeCtx = await browser.newContext({
      ignoreHTTPSErrors: true,
      baseURL: PWA_ORIGIN,
      storageState: `${AUTH_DIR}/pwa-office.json`,
    })
    try {
      const officeReq = officeCtx.request
      const officeHeaders = await pwaHeaders(officeReq)
      const subResp = await officeReq.post(PUSH_API, {
        data: { subscription: { endpoint, keys: { p256dh, auth } } },
        headers: officeHeaders,
      })
      expect(subResp.ok(), `office subscribe: ${subResp.status()}`).toBeTruthy()
    } finally {
      await officeCtx.close()
    }

    // Create a queue ticket in "queued" state as the admin user.
    // Raise capacity first so the ticket goes directly to queued.
    let ticketId
    try {
      const { withCapacity, customerByNumber } = require('../authHelper')
      await withCapacity(request, 5, async () => {
        const customer = await customerByNumber(request, 'C0001')
        const headers = await pwaHeaders(request)
        const resp = await request.post('/api/v1/queue-tickets/enqueue-customer/', {
          data: { customer_id: customer.id, olives_kg: '100.00' },
          headers,
        })
        expect(resp.ok(), `enqueue-customer: ${resp.status()}`).toBeTruthy()
        const ticket = await resp.json()
        ticketId = ticket.id
        expect(ticket.status, 'ticket status').toBe('queued')
      }, PWA_ORIGIN)

      await test.step('push-sink receives the queue notification for the office user', async () => {
        const entries = await pollPushSink(request, endpointPath, { timeoutMs: 25_000 })
        expect(entries[0].authorization, 'VAPID auth present').toMatch(/^vapid\s/i)
        expect(entries[0].content_encoding, 'aes128gcm encoding').toMatch(/aes128gcm/i)
      })
    } finally {
      // Cleanup: remove the ticket.
      if (ticketId) {
        const headers = await pwaHeaders(request)
        await request.delete(`/api/v1/queue-tickets/${ticketId}/`, { headers }).catch(() => {})
      }
      // Cleanup: remove the office subscription.
      const officeCtx2 = await browser.newContext({
        ignoreHTTPSErrors: true,
        baseURL: PWA_ORIGIN,
        storageState: `${AUTH_DIR}/pwa-office.json`,
      })
      const officeHeaders2 = await pwaHeaders(officeCtx2.request)
      await officeCtx2.request.delete(PUSH_API, { data: { endpoint }, headers: officeHeaders2 }).catch(() => {})
      await officeCtx2.close()
    }
  })

  test('viewer cannot subscribe (push API: enabled:false, POST→403)', async ({ page, request, browser }) => {
    const viewerCtx = await browser.newContext({
      ignoreHTTPSErrors: true,
      baseURL: PWA_ORIGIN,
      storageState: `${AUTH_DIR}/pwa-viewer.json`,
    })
    try {
      const viewerReq = viewerCtx.request

      await test.step('GET push API as viewer → enabled:false, push_events:[]', async () => {
        const resp = await viewerReq.get(PUSH_API)
        expect(resp.ok()).toBe(true)
        const data = await resp.json()
        expect(data.enabled, 'enabled false for viewer').toBe(false)
        expect(data.public_key, 'no public key for viewer').toBe('')
        // push_events is always present in the response (empty for roles that cannot subscribe).
        expect(Array.isArray(data.push_events), 'push_events is array for viewer').toBe(true)
      })

      await test.step('POST subscription as viewer → 403', async () => {
        const headers = await pwaHeaders(viewerReq)
        const resp = await viewerReq.post(PUSH_API, {
          data: { subscription: { endpoint: `${PUSH_SINK}/push/viewer-noop`, keys: { p256dh: 'x', auth: 'y' } } },
          headers,
        })
        expect(resp.status(), 'POST push as viewer').toBe(403)
      })
    } finally {
      await viewerCtx.close()
    }
  })
})

// ─── The administrator's general switch ───────────────────────────────────────

test.describe('General push switch', () => {
  const POLICY_API = '/api/v1/admin-policy/notifications/'
  // how long a push of a queued task would take to reach the sink (it arrives in about a second)
  const QUIET_MS = 8_000

  /** A partita created queued by the admin (the actor, never a recipient): its id. */
  async function queuedTicket(request) {
    const { withCapacity, customerByNumber } = require('../authHelper')
    let id
    await withCapacity(request, 5, async () => {
      const customer = await customerByNumber(request, 'C0001')
      const resp = await request.post('/api/v1/queue-tickets/enqueue-customer/', {
        data: { customer_id: customer.id, olives_kg: '100.00' },
        headers: await pwaHeaders(request),
      })
      expect(resp.ok(), `enqueue-customer: ${resp.status()}`).toBeTruthy()
      const ticket = await resp.json()
      expect(ticket.status, 'ticket status').toBe('queued')
      id = ticket.id
    }, PWA_ORIGIN)
    return id
  }

  async function sinkEntries(request, endpointPath) {
    const log = await (await request.get(`${PUSH_SINK}/log`)).json()
    return log.filter((entry) => entry.path === endpointPath)
  }

  /** The admin's notifications panel of the administrative rules, after a reload. */
  async function openPolicy(page) {
    await page.goto('/admin_policies', { waitUntil: 'domcontentloaded' })
    await page.getByTestId('admin-policies-tab-notifications').click()
    const panel = page.getByTestId('admin-policies-panel-notifications')
    await expect(panel.getByTestId('policy-notify-push-enabled')).toBeVisible()
    return panel
  }

  async function savePolicy(page, panel) {
    const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith(POLICY_API))
    await panel.getByTestId('policy-notify-save').click()
    expect((await saved).status(), 'PATCH of the notifications policy').toBe(200)
  }

  test("the admin turns push off: an office device shows the reason and receives nothing, then it is back on", async ({ page, request, browser }) => {
    const endpoint = uniqueEndpoint('switch')
    const { p256dh, auth } = makeSubscriptionKeys()
    const endpointPath = new URL(endpoint).pathname
    const stored = await (await request.get(POLICY_API)).json()
    expect(stored.push_enabled, 'the shared stack starts with push on').toBe(true)

    const officeCtx = await browser.newContext({
      ignoreHTTPSErrors: true,
      baseURL: PWA_ORIGIN,
      serviceWorkers: 'allow',
      storageState: `${AUTH_DIR}/pwa-office.json`,
    })
    await officeCtx.grantPermissions(['notifications'], { origin: PWA_ORIGIN })
    const office = await officeCtx.newPage()
    await office.addInitScript(() => {
      try { window.localStorage.setItem('oilmill-push-prompt', 'answered') } catch { /**/ }
    })
    await office.addInitScript(PUSH_MANAGER_MOCK, { endpoint, p256dh, auth })
    const tickets = []

    try {
      await test.step('the office turns push on on its device', async () => {
        await office.goto('/settings', { waitUntil: 'domcontentloaded' })
        await openPushCard(office)
        await office.getByTestId('pwa-push-enable').click()
        await expect(office.getByTestId('pwa-push-status')).toHaveAttribute('data-state', 'on', { timeout: 10_000 })
      })

      await test.step('the admin turns "Notifiche push" off in the administrative rules', async () => {
        const panel = await openPolicy(page)
        const general = panel.getByTestId('policy-notify-push-enabled')
        await expect(general).toBeChecked()
        await general.uncheck()
        await expect(panel.getByTestId('policy-notify-push')).toBeDisabled()
        await savePolicy(page, panel)
        expect((await (await request.get(POLICY_API)).json()).push_enabled).toBe(false)
      })

      await test.step('the office device says the server has push off', async () => {
        await office.reload({ waitUntil: 'domcontentloaded' })
        await openPushCard(office)
        await expect(office.getByTestId('pwa-push-status')).toHaveAttribute('data-state', 'server_disabled', { timeout: 10_000 })
      })

      await test.step('a partita entering the queue reaches no device', async () => {
        tickets.push(await queuedTicket(request))
        for (let waited = 0; waited < QUIET_MS; waited += 1_000) {
          expect(await sinkEntries(request, endpointPath), 'no push with the switch off').toEqual([])
          await office.waitForTimeout(1_000)
        }
        expect(await sinkEntries(request, endpointPath)).toEqual([])
      })

      await test.step('the admin turns it back on', async () => {
        const panel = await openPolicy(page)
        const general = panel.getByTestId('policy-notify-push-enabled')
        await expect(general).not.toBeChecked()
        await expect(panel.getByTestId('policy-notify-push')).toBeDisabled()
        await general.check()
        await expect(panel.getByTestId('policy-notify-push')).toBeEnabled()
        await savePolicy(page, panel)
      })

      await test.step('the same device is on again and receives the next partita only', async () => {
        await office.reload({ waitUntil: 'domcontentloaded' })
        await openPushCard(office)
        await expect(office.getByTestId('pwa-push-status')).toHaveAttribute('data-state', 'on', { timeout: 10_000 })
        const ticket = await queuedTicket(request)
        tickets.push(ticket)
        const entries = await pollPushSink(request, endpointPath, { timeoutMs: 25_000 })
        // RFC 8030 Topic: the event and the partita's id; the one created while off never left
        const [silenced] = tickets
        expect(entries.every((entry) => entry.topic.endsWith(`-${ticket}`)), entries.map((entry) => entry.topic).join()).toBe(true)
        expect((await sinkEntries(request, endpointPath)).filter((entry) => entry.topic.endsWith(`-${silenced}`))).toEqual([])
      })
    } finally {
      const now = await (await request.get(POLICY_API)).json()
      if (now.push_enabled !== stored.push_enabled) {
        const restored = await request.patch(POLICY_API, { data: { push_enabled: stored.push_enabled }, headers: await pwaHeaders(request) })
        expect(restored.ok(), 'restore the general push switch').toBeTruthy()
      }
      const headers = await pwaHeaders(request)
      for (const id of tickets) await request.delete(`/api/v1/queue-tickets/${id}/`, { headers }).catch(() => {})
      const officeHeaders = await pwaHeaders(officeCtx.request)
      await officeCtx.request.delete(PUSH_API, { data: { endpoint }, headers: officeHeaders }).catch(() => {})
      await officeCtx.close()
    }
  })
})

// ─── CDP push delivery ────────────────────────────────────────────────────────

test.describe('CDP push delivery', () => {
  /**
   * A push delivered to the service worker (CDP ServiceWorker.deliverPushMessage) is shown as a
   * notification: the registration lists it. Read from the page, never from the worker, which
   * the browser stops when idle.
   */
  test('a push delivered to the service worker is shown as a notification', async ({ page, context }) => {
    await context.grantPermissions(['notifications'], { origin: PWA_ORIGIN })
    const session = await context.newCDPSession(page)
    await session.send('ServiceWorker.enable')

    let registrationId

    await test.step('navigate, ensure SW is active and controlling the page, get registrationId', async () => {
      // Listen for the registration event BEFORE navigating so we don't miss it.
      let resolved = false
      const found = new Promise((resolve) => {
        session.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
          if (resolved) return
          const reg = (registrations ?? []).find((r) => r.scopeURL === `${PWA_ORIGIN}/`)
          if (reg) { registrationId = reg.registrationId; resolved = true; resolve() }
        })
      })

      await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
      // Wait for the SW to activate, then reload so the SW controls the navigation.
      await waitForSwReady(page)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), { timeout: 15_000 })

      // CDP fires workerRegistrationUpdated for existing registrations after enable and
      // again on each navigation.  Wait for the pwa.e2e scope registration.
      await Promise.race([found, new Promise((r) => setTimeout(r, 8_000))])
      expect(registrationId, 'SW registrationId obtained via CDP').toBeTruthy()
    })

    await test.step('deliver a push to the service worker', async () => {
      await session.send('ServiceWorker.deliverPushMessage', {
        origin: PWA_ORIGIN,
        registrationId,
        data: JSON.stringify({ title: 'CDP test', body: 'Push from CDP', tag: 'e2e-cdp', data: { event: 'queue.created' } }),
      })
    })

    await session.send('ServiceWorker.disable')

    await test.step('the registration shows the notification', async () => {
      await expect.poll(async () => page.evaluate(async () => {
        const registration = await navigator.serviceWorker.ready
        return (await registration.getNotifications({ tag: 'e2e-cdp' })).map((n) => ({ title: n.title, body: n.body }))
      }), { timeout: 10_000 }).toEqual([{ title: 'CDP test', body: 'Push from CDP' }])
    })
  })
})

// ─── Permission denied ────────────────────────────────────────────────────────

test.describe('Permission denied', () => {
  test('push status shows "denied" when permission is blocked', async ({ page }) => {
    // Override Notification.permission to 'denied' so pushSupport() returns denied.
    await page.addInitScript(() => {
      Object.defineProperty(Notification, 'permission', { get: () => 'denied', configurable: true })
    })

    await page.goto('/settings', { waitUntil: 'domcontentloaded' })
    await openPushCard(page)

    await expect(page.getByTestId('pwa-push-status')).toHaveAttribute('data-state', 'denied', { timeout: 10_000 })
  })
})

// ─── Logout and login: subscription ownership ────────────────────────────────

test.describe('Subscription ownership', () => {
  /**
   * Conflict: same endpoint, different keys → 409 push_subscription_conflict.
   *
   * The backend keeps at most one row per endpoint.  When user B POSTs an endpoint that
   * already belongs to user A, it may pass to B only if the encryption keys match (the
   * keys are bound to the browser's PushSubscription object — a device presents the same
   * keys every time for the same subscription).  Keys that differ mean "different device
   * or renewed subscription": the backend rejects the POST with 409 so user A's
   * subscription is not silently revoked.
   *
   * This test requires TWO different users: the same-user upsert (renewing own keys)
   * always succeeds; the 409 is only raised when the keys come from a different user.
   */
  test('POST same endpoint with different keys → 409 push_subscription_conflict', async ({ request, browser }) => {
    const endpoint = uniqueEndpoint('conflict')
    const { p256dh: p256dhA, auth: authA } = makeSubscriptionKeys()
    const { p256dh: p256dhB, auth: authB } = makeSubscriptionKeys()

    await test.step('admin registers endpoint with key set A', async () => {
      const headers = await pwaHeaders(request)
      const resp = await request.post(PUSH_API, {
        data: { subscription: { endpoint, keys: { p256dh: p256dhA, auth: authA } } },
        headers,
      })
      expect(resp.ok(), `admin subscribe: ${resp.status()}`).toBeTruthy()
    })

    // Office user tries to claim the same endpoint with DIFFERENT encryption keys.
    // The backend refuses because the keys prove device identity — different keys mean
    // a different device (or renewed subscription), which would silently revoke admin's
    // subscription, so it returns 409 instead.
    const officeCtx = await browser.newContext({
      ignoreHTTPSErrors: true,
      baseURL: PWA_ORIGIN,
      storageState: `${AUTH_DIR}/pwa-office.json`,
    })
    try {
      await test.step('office POST same endpoint with different keys → 409', async () => {
        const headers = await pwaHeaders(officeCtx.request)
        const resp = await officeCtx.request.post(PUSH_API, {
          data: { subscription: { endpoint, keys: { p256dh: p256dhB, auth: authB } } },
          headers,
        })
        expect(resp.status(), 'same endpoint, different keys → conflict').toBe(409)
        const body = await resp.json()
        // The error code must be push_subscription_conflict (checked case-insensitively).
        const code = body.code ?? body.detail ?? body.error ?? ''
        expect(String(code).toLowerCase(), 'error code is push_subscription_conflict').toContain('push_subscription_conflict')
      })
    } finally {
      await officeCtx.close()
    }

    // Cleanup: admin deletes the endpoint.
    const cleanHeaders = await pwaHeaders(request)
    await request.delete(PUSH_API, { data: { endpoint }, headers: cleanHeaders }).catch(() => {})
  })

  /**
   * The upsert-by-endpoint invariant: when user B POSTs an endpoint already owned
   * by user A, the row passes to user B.  Verified via:
   *   1. Admin POSTs endpoint E → admin owns it; admin's test push → push-sink receives it.
   *   2. Office POSTs the same endpoint E → office owns it.
   *   3. Admin's test push → 404 (admin has no subscriptions).
   *   4. Office's test push → push-sink receives it.
   */
  test('endpoint upsert: second login re-registers the subscription under the new user', async ({ request, browser }) => {
    const endpoint = uniqueEndpoint('ownership')
    // Same keys for both admin and office: on a real browser the PushManager returns the
    // same PushSubscription object as long as the endpoint has not been renewed, so the
    // second POST after login presents identical p256dh/auth.  Using the same keys here
    // is both realistic and required: the backend upsert only transfers ownership when
    // p256dh+auth match; mismatched keys produce a 409 (see the conflict test above).
    const { p256dh, auth } = makeSubscriptionKeys()
    const endpointPath = new URL(endpoint).pathname

    await test.step('register endpoint under admin', async () => {
      const headers = await pwaHeaders(request)
      const resp = await request.post(PUSH_API, {
        data: { subscription: { endpoint, keys: { p256dh, auth } } },
        headers,
      })
      expect(resp.ok(), `admin subscribe: ${resp.status()}`).toBeTruthy()
    })

    await test.step('admin test push → arrives at push-sink', async () => {
      const headers = await pwaHeaders(request)
      const resp = await request.post(PUSH_TEST_API, { data: { endpoint }, headers })
      expect(resp.ok(), `admin test push: ${resp.status()}`).toBeTruthy()
      const { sent } = await resp.json()
      expect(sent, 'test push sent count').toBe(1)
      await pollPushSink(request, endpointPath, { timeoutMs: 10_000 })
    })

    // Clear the log between the two sends.
    await request.delete(`${PUSH_SINK}/log`)

    // Office takes over the same endpoint (simulates resyncPush after login on shared device).
    const officeCtx = await browser.newContext({
      ignoreHTTPSErrors: true,
      baseURL: PWA_ORIGIN,
      storageState: `${AUTH_DIR}/pwa-office.json`,
    })
    try {
      const officeReq = officeCtx.request
      const officeHeaders = await pwaHeaders(officeReq)

      await test.step('office re-registers the same endpoint (upsert)', async () => {
        const resp = await officeReq.post(PUSH_API, {
          data: { subscription: { endpoint, keys: { p256dh, auth } } },
          headers: officeHeaders,
        })
        expect(resp.ok(), `office subscribe: ${resp.status()}`).toBeTruthy()
      })

      await test.step('admin test push → 404 (admin no longer has this endpoint)', async () => {
        const headers = await pwaHeaders(request)
        const resp = await request.post(PUSH_TEST_API, { data: { endpoint }, headers })
        // Admin's subscription list no longer contains this endpoint.
        expect(resp.status(), 'admin has no subscription after upsert').toBe(404)
      })

      await test.step('office test push → push-sink receives it', async () => {
        const freshHeaders = await pwaHeaders(officeReq)
        const resp = await officeReq.post(PUSH_TEST_API, { data: { endpoint }, headers: freshHeaders })
        expect(resp.ok(), `office test push: ${resp.status()}`).toBeTruthy()
        await pollPushSink(request, endpointPath, { timeoutMs: 10_000 })
      })
    } finally {
      // Cleanup: delete office's subscription.
      const freshCtx = await browser.newContext({
        ignoreHTTPSErrors: true,
        baseURL: PWA_ORIGIN,
        storageState: `${AUTH_DIR}/pwa-office.json`,
      })
      const cleanHeaders = await pwaHeaders(freshCtx.request)
      await freshCtx.request.delete(PUSH_API, { data: { endpoint }, headers: cleanHeaders }).catch(() => {})
      await freshCtx.close()
      await officeCtx.close()
    }
  })
})

// ─── iOS install dialog ───────────────────────────────────────────────────────

test.describe('iOS install', () => {
  test('"Install app" with iPhone user agent → iOS modal appears', async ({ browser }) => {
    const iosCtx = await browser.newContext({
      ignoreHTTPSErrors: true,
      serviceWorkers: 'allow',
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) ' +
        'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      storageState: `${AUTH_DIR}/pwa-admin.json`,
    })
    const page = await iosCtx.newPage()

    try {
      await page.addInitScript(() => {
        // iOS outside the Home Screen: standalone is undefined.
        Object.defineProperty(navigator, 'standalone', { get: () => undefined, configurable: true })
        try { window.localStorage.setItem('oilmill-push-prompt', 'answered') } catch { /**/ }
      })

      await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      await test.step('open user menu', async () => {
        await page.getByTestId('shell-user-menu').click()
        await expect(page.getByTestId('pwa-install')).toBeVisible()
      })

      await test.step('click Install app → iOS help modal appears', async () => {
        await page.getByTestId('pwa-install').click()
        // The Mantine Modal content has data-test-subj="pwa-install-ios" via attributes.
        await expect(page.getByTestId('pwa-install-ios')).toBeVisible()
      })
    } finally {
      await iosCtx.close()
    }
  })

  test('the forklift installs from the key pad of its fullscreen view', async ({ browser }) => {
    const iosCtx = await browser.newContext({
      ignoreHTTPSErrors: true,
      serviceWorkers: 'allow',
      viewport: { width: 1280, height: 800 },
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) ' +
        'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      storageState: `${AUTH_DIR}/pwa-forklift.json`,
    })
    const page = await iosCtx.newPage()

    try {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'standalone', { get: () => undefined, configurable: true })
        try { window.localStorage.setItem('oilmill-push-prompt', 'answered') } catch { /**/ }
      })

      // the forklift's landing page, without the user menu
      await page.goto('/tablet_customers', { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('fullscreen-nav-menu')).toBeVisible()
      await expect(page.getByTestId('shell-user-menu')).toHaveCount(0)

      await test.step('the key pad offers "Installa app"', async () => {
        await page.getByTestId('fullscreen-nav-menu').click()
        await expect(page.getByTestId('fullscreen-nav-keypad').getByTestId('fullscreen-install')).toBeVisible()
      })

      await test.step('it opens the Home Screen instructions', async () => {
        await page.getByTestId('fullscreen-install').click()
        await expect(page.getByTestId('pwa-install-ios')).toBeVisible()
        await expect(page.getByTestId('fullscreen-nav-keypad')).toHaveCount(0)
      })
    } finally {
      await iosCtx.close()
    }
  })
})
