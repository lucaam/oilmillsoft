// Helpers of the queue board specs (docs/specs/fase-2-ux-offline.md §2.2, WP5): data made
// through the API for the customers reserved to WP5 (C0036-C0040), the board's locators and
// the checks of a touch target. Specs restore what they change in `finally`.
//
//   const q = queueApi(page)                    // the page's session (or apiAs(...))
//   const ticket = await q.manualPartita('C0036', '333.50')
//   await q.setStatus(ticket, 'milling')
//   await q.dispose(ticket)                     // back to the queue when possible, then removed
//   await withAdminCapacity(2, async () => { ... })   // as e2e.admin, whatever the page's role
//   const card = ticketCard(page, ticket)       // [data-test-subj=queue-ticket-card][data-ticket-id]
const { expect } = require('@playwright/test')
const { apiAs, customerByNumber, withCapacity } = require('../authHelper')
const { api } = require('./fase2')

const LANES = ['queued', 'milling', 'completed', 'collected']
const LANE_OF = { registered: 'queued', accepted: 'queued', queued: 'queued', milling: 'milling', completed: 'completed', collected: 'collected' }

async function json(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.json()
}

// `target`: a page, an APIRequestContext or an apiAs(...) device (paths relative to /api/v1).
function queueApi(target) {
  const client = api(target)
  const call = client
  const self = {
    client,
    async customer(number) {
      return customerByNumber(client.request, number)
    },
    // A partita typed by hand (no weighings), queued now.
    async manualPartita(customerNumber, olivesKg = '200.00') {
      const customer = await self.customer(customerNumber)
      return json(await call.post('/queue-tickets/enqueue-customer/', { customer_id: customer.id, olives_kg: String(olivesKg) }), `enqueue ${customerNumber}`)
    },
    // A validated manual weighing of the customer, dated yesterday (today's revenue stays as
    // seeded): it becomes a suggestion until it is enqueued.
    async validatedWeighing(customerNumber, grossKg) {
      const customer = await self.customer(customerNumber)
      const yesterday = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
      const created = await json(await call.post('/weighings/manual/', { customer_id: customer.id, occurred_at: yesterday, gross_kg: String(grossKg), movement_type: 1 }), 'manual weighing')
      return json(await call.post(`/weighings/${created.id}/validate/`, {}), `validate weighing ${created.id}`)
    },
    async ticket(id) {
      return json(await call.get(`/queue-tickets/${id}/`), `GET ticket ${id}`)
    },
    async ticketStatus(id) {
      const response = await call.get(`/queue-tickets/${id}/`)
      return response.status() === 404 ? null : (await json(response, `GET ticket ${id}`)).status
    },
    async active() {
      return json(await call.get('/queue-tickets/?scope=active'), 'active queue')
    },
    async setStatus(ticketOrId, status, extra = {}) {
      const id = ticketOrId.id ?? ticketOrId
      return json(await call.post(`/queue-tickets/${id}/set-status/`, { status, ...extra }), `set-status ${id} -> ${status}`)
    },
    async suggestions() {
      return json(await call.get('/queue-tickets/suggestions/'), 'suggestions')
    },
    async statusEvents(ticketId) {
      const events = await json(await call.get('/audit-events/?event_type=queue.status_changed&limit=200'), 'audit events')
      return events.filter((event) => event.payload?.ticket_id === ticketId)
    },
    // Best effort clean-up of a partita a spec made: back to the queue (only without oil) and
    // removed. A partita with its oil stays (the milling is the oil's history).
    async dispose(ticketOrId) {
      const id = ticketOrId?.id ?? ticketOrId
      if (!id) return
      const response = await call.get(`/queue-tickets/${id}/`)
      if (response.status() === 404) return
      const current = await response.json()
      if (current.status === 'milling') await call.post(`/queue-tickets/${id}/set-status/`, { status: 'queued' })
      await call.post(`/queue-tickets/${id}/remove/`, {})
    },
  }
  return self
}

// The milling capacity set by an administrator from a context of its own (the page may be
// signed in as the tablet), restored afterwards.
async function withAdminCapacity(capacity, fn) {
  const admin = await apiAs('admin')
  try {
    return await withCapacity(admin.request, capacity, fn)
  } finally {
    await admin.dispose()
  }
}

const board = (page) => page.locator('[data-test-subj="queue-board"]')
const lane = (page, name) => page.locator(`[data-test-subj="queue-lane-${name}"]`)
const ticketCard = (page, ticketOrId) => page.locator(`[data-test-subj="queue-ticket-card"][data-ticket-id="${ticketOrId.id ?? ticketOrId}"]`)
const laneOf = (status) => LANE_OF[status]

// The collected lane is closed by default on the columns layout.
async function openCollected(page) {
  const toggle = page.locator('[data-test-subj="queue-lane-toggle-collected"]')
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
}

// The moves offered in a card's "⋯" menu (queue-menu-<move>), the menu closed again.
async function menuMoves(page, card) {
  const button = card.locator('[data-test-subj="queue-card-menu"]')
  if ((await button.count()) === 0) return []
  await button.click()
  const panel = page.locator('[data-test-subj="queue-card-menu-panel"]')
  await expect(panel).toBeVisible()
  const subjects = await panel.locator('[data-test-subj^="queue-menu-"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-test-subj')))
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  const extras = new Set(['queue-menu-edit-oil', 'queue-menu-remove', 'queue-menu-weighings'])
  return subjects.filter((subject) => !extras.has(subject)).map((subject) => subject.replace('queue-menu-', ''))
}

async function openAddFlyout(page) {
  await page.locator('[data-test-subj="queue-add-open"]').click()
  const flyout = page.locator('[data-test-subj="queue-add-flyout"]')
  await expect(flyout).toBeVisible()
  return flyout
}

// §2.4: at least 48×48 px on touch.
async function expectTouchTarget(locator, what) {
  await expect(locator, what).toBeVisible()
  const box = await locator.boundingBox()
  expect(box, `${what}: bounding box`).toBeTruthy()
  expect(box.height, `${what}: height`).toBeGreaterThanOrEqual(47.5)
  expect(box.width, `${what}: width`).toBeGreaterThanOrEqual(47.5)
}

async function expectNoHorizontalScroll(page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }))
  expect(scrollWidth, 'no horizontal scroll').toBeLessThanOrEqual(innerWidth)
}

// Requests of a kind seen by the page: [{ method, url, body }].
function recordRequests(page, predicate) {
  const seen = []
  page.on('request', (request) => {
    if (predicate(request)) seen.push({ method: request.method(), url: request.url(), body: request.postDataJSON?.() ?? null, headers: request.headers() })
  })
  return seen
}
const isSetStatus = (request) => request.method() === 'POST' && /\/api\/v1\/queue-tickets\/\d+\/set-status\/$/.test(request.url())
const isBatchPatch = (request) => request.method() === 'PATCH' && /\/api\/v1\/milling-batches\/\d+\/$/.test(request.url())

module.exports = {
  LANES,
  board,
  expectNoHorizontalScroll,
  expectTouchTarget,
  isBatchPatch,
  isSetStatus,
  lane,
  laneOf,
  menuMoves,
  openAddFlyout,
  openCollected,
  queueApi,
  recordRequests,
  ticketCard,
  withAdminCapacity,
}
