// Shared API and data helpers: `api(page)` wraps Playwright requests in a domain-specific client
// with create* methods for customers, partite, weighings, receipts and more.
// Specs create their own data through the API instead of relying on seeded partite that other
// specs change; customers get a prefix (F2OLIO01, F2LIST01...) outside the C0006-C0060 UX ranges.
//
//   const { api, anonymousContext } = require('./helpers/api')
//   const f2 = api(page)                                   // the page's session (admin by default)
//   const customer = await f2.createCustomer('F2LIST')
//   const ticket = await f2.createCompletedPartita({ customerNumber: customer.customer_number, grossKg: 275, oilLiters: '41.25' })
//   const { number, pin, token } = await f2.printReceipt(ticket.weighings[0])
//
// Reserved file (§5.1): packages ask the orchestrator for changes instead of editing it.
const { expect, request: playwrightRequest } = require('@playwright/test')
const { ADMIN, apiLogin, csrfHeaders } = require('../authHelper')

const API_BASE = '/api/v1'
// Contexts created here get every option they do not set (baseURL, device) from the running
// project, as Playwright Test fills them in; the storage is always set, or they would inherit
// the project's admin session.
const EMPTY_STORAGE = { cookies: [], origins: [] }

const apiPath = (path) => (path.startsWith(`${API_BASE}/`) ? path : `${API_BASE}${path}`)
// yesterday by default: today's revenue stays as seeded (revenue-today.spec.js)
const yesterday = () => new Date(Date.now() - 24 * 3600 * 1000).toISOString()

async function expectOk(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response
}

async function json(response, what) {
  await expectOk(response, what)
  return response.status() === 204 ? null : response.json()
}

// Customer surnames never contain the number (public on the TV and in the portal), so a
// privacy check can look for the full name: 1 -> "A", 2 -> "B", ..., 27 -> "AA".
const letters = (index) => (index > 26 ? letters(Math.floor((index - 1) / 26)) : '') + String.fromCharCode(65 + ((index - 1) % 26))

// The seeded superuser in a context of its own (another device): for the settings a test
// must change and restore, whatever the session of the spec's page.
async function superuserClient() {
  const context = await playwrightRequest.newContext({ storageState: EMPTY_STORAGE })
  try {
    await apiLogin(context, ADMIN.username, ADMIN.password)
  } catch (error) {
    await context.dispose()
    throw error
  }
  return { client: api(context), dispose: () => context.dispose() }
}

// API client of a page's (or a request context's) session, with the CSRF header on writes.
// Paths are relative to /api/v1 ("/customers/"). The HTTP methods return the raw APIResponse,
// so specs can check refusals (403, 409); the helpers below expect success.
function api(pageOrRequest) {
  const request = pageOrRequest.request ?? pageOrRequest
  const write = (method) => async (path, data, options = {}) => request[method](apiPath(path), {
    ...options,
    ...(data === undefined ? {} : { data }),
    headers: { ...(await csrfHeaders(request)), ...options.headers },
  })

  const client = {
    request,
    get: (path, options) => request.get(apiPath(path), options),
    post: write('post'),
    put: write('put'),
    patch: write('patch'),
    delete: write('delete'),

    // GET, expecting 2xx: the parsed JSON
    async getJson(path) {
      return json(await client.get(path), `GET ${path}`)
    },

    async customerByNumber(customerNumber) {
      const page = await client.getJson(`/customers/?search=${encodeURIComponent(customerNumber)}&page_size=200`)
      const customer = (page.results ?? page).find((item) => item.customer_number === customerNumber)
      expect(customer, `customer ${customerNumber}`).toBeTruthy()
      return customer
    },

    // A customer numbered <prefix>NN (the next free number of that prefix), named "Fase
    // Collaudo A", "Fase Collaudo B"... `fields` override the defaults: a person with an address
    // (the serializer requires one), not a member.
    async createCustomer(prefix, fields = {}) {
      const existing = await client.getJson(`/customers/?search=${encodeURIComponent(prefix)}&page_size=200`)
      const pattern = new RegExp(`^${prefix}(\\d+)$`)
      const used = (existing.results ?? existing)
        .map((item) => pattern.exec(item.customer_number || ''))
        .filter(Boolean)
        .map((match) => Number(match[1]))
      const index = Math.max(0, ...used) + 1
      const customerNumber = `${prefix}${String(index).padStart(2, '0')}`
      const created = await client.post('/customers/', {
        customer_number: customerNumber,
        first_name: 'Fase',
        last_name: `Collaudo ${letters(index)}`,
        country_code: 'IT',
        street_type: 'Via',
        street_name: 'degli Ulivi',
        street_number: '1',
        is_member: false,
        ...fields,
      })
      return json(created, `create customer ${customerNumber}`)
    },

    // A manual weighing of `grossKg` (crates and tare from the settings), validated. Without a
    // queue: it becomes a suggestion until it is enqueued.
    async createValidatedWeighing({ customer, customerId, grossKg, occurredAt = yesterday(), boxCount, movementType = 1 }) {
      const id = customerId ?? customer?.id
      expect(id, 'createValidatedWeighing needs a customer').toBeTruthy()
      const created = await json(await client.post('/weighings/manual/', {
        customer_id: id,
        occurred_at: occurredAt,
        gross_kg: String(grossKg),
        movement_type: movementType,
        ...(boxCount ? { box_count: boxCount } : {}),
      }), 'create manual weighing')
      return json(await client.post(`/weighings/${created.id}/validate/`), `validate weighing ${created.id}`)
    },

    // A partita of one validated weighing, milled and completed with its oil (`oilLiters` or
    // `oilKg`, as decimal strings). Needs a session that may enqueue and mill (STAFF or tablet).
    // If every milling slot is busy (the seed keeps one partita milling), the superuser raises
    // the capacity from its own context and restores it before this returns.
    async createCompletedPartita({ customerNumber, grossKg, oilLiters, oilKg, occurredAt }) {
      expect(oilLiters === undefined || oilKg === undefined, 'oilLiters or oilKg, not both').toBeTruthy()
      const customer = await client.customerByNumber(customerNumber)
      await client.createValidatedWeighing({ customer, grossKg, occurredAt })
      const ticket = await json(await client.post('/queue-tickets/enqueue-weighings/', { customer_id: customer.id }), `enqueue ${customerNumber}`)
      const setStatus = (status, extra = {}) => client.post(`/queue-tickets/${ticket.id}/set-status/`, { status, ...extra })

      let superuser = null
      let restoreCapacity = null
      try {
        let started = await setStatus('milling')
        if (started.status() === 409) {
          superuser = await superuserClient()
          const settings = await superuser.client.getJson('/app-settings/')
          const active = await superuser.client.getJson('/queue-tickets/?scope=active')
          const milling = (active.results ?? active).filter((item) => item.status === 'milling').length
          await expectOk(await superuser.client.patch('/app-settings/', { milling_capacity: Math.max(settings.milling_capacity, milling + 1) }), 'raise the milling capacity')
          restoreCapacity = settings.milling_capacity
          started = await setStatus('milling')
        }
        await expectOk(started, `start milling ${customerNumber}`)
        const oil = oilKg !== undefined ? { oil_kg: String(oilKg) } : oilLiters !== undefined ? { oil_liters: String(oilLiters) } : {}
        await expectOk(await setStatus('completed', oil), `complete ${customerNumber}`)
      } finally {
        try {
          if (restoreCapacity !== null) {
            await expectOk(await superuser.client.patch('/app-settings/', { milling_capacity: restoreCapacity }), 'restore the milling capacity')
          }
        } finally {
          await superuser?.dispose()
        }
      }
      return client.getJson(`/queue-tickets/${ticket.id}/`)
    },

    // Prints the delivery receipt of a weighing (F4: POST /weighings/{id}/receipt/, a PDF).
    // Returns the receipt number, the PIN (customer copy only), the response itself and the
    // token of this weighing's public page (/public/weighing?t=<token>): from the response's
    // `X-Public-Token` header, or from the weighing's `public_token` when its serializer exposes
    // it; null otherwise (never the token of another delivery). Specs that need the token
    // without a receipt use reissuePublicToken.
    async printReceipt(weighingOrId, { format = 't80', copy = 'customer', lang = 'it' } = {}) {
      const weighingId = weighingOrId?.id ?? weighingOrId
      const response = await expectOk(await client.post(`/weighings/${weighingId}/receipt/`, { format, copy, lang }), `print receipt of weighing ${weighingId}`)
      const headers = response.headers()
      const token = headers['x-public-token'] ?? (await client.getJson(`/weighings/${weighingId}/`)).public_token ?? null
      return {
        number: Number(headers['x-receipt-number']),
        pin: headers['x-receipt-pin'] ?? null,
        token,
        response,
      }
    },

    // A new public link for the weighing (STAFF), and its token: the old link (and the QR that
    // shows it) stops working, and so does a PIN issued for it.
    async reissuePublicToken(weighingOrId) {
      const weighingId = weighingOrId?.id ?? weighingOrId
      const data = await json(await client.post(`/weighings/${weighingId}/reissue-public-link/`), `reissue the public link of weighing ${weighingId}`)
      const token = new URL(data.public_weighing_url, 'http://localhost').searchParams.get('t')
      expect(token, `token in ${data.public_weighing_url}`).toBeTruthy()
      return token
    },
  }
  return client
}

// A browser context with no session (cookies and storage empty): the TV, a customer's phone.
// Everything else (baseURL, device) comes from the running project. Inheriting the admin's
// storage state, a login there would end the admin's session.
async function anonymousContext(browser, options = {}) {
  return browser.newContext({ ...options, storageState: EMPTY_STORAGE })
}

module.exports = {
  anonymousContext,
  api,
}
