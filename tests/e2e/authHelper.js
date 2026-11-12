const { expect, request: playwrightRequest } = require('@playwright/test')
const path = require('path')

// Users created by `manage.py ensure_superuser` and `manage.py seed_e2e` (see scripts/run_e2e.sh).
const ADMIN = { username: 'admin', password: 'admin123' }
const E2E_PASSWORD = process.env.OILMILL_E2E_PASSWORD || 'E2ePassword123!'
const SEED_USERS = {
  admin: { username: 'e2e.admin', password: E2E_PASSWORD },
  office: { username: 'e2e.office', password: E2E_PASSWORD },
  tablet: { username: 'e2e.tablet', password: E2E_PASSWORD },
  forklift: { username: 'e2e.forklift', password: E2E_PASSWORD },
  viewer: { username: 'e2e.viewer', password: E2E_PASSWORD },
}

const AUTH_DIR = path.join(__dirname, '.auth')

async function csrfHeaders(request) {
  await request.get('/api/v1/auth/state/')
  const state = await request.storageState()
  const csrf = state.cookies.find((cookie) => cookie.name === 'csrftoken')
  return csrf ? { 'X-CSRFToken': csrf.value } : {}
}

async function apiLogin(request, username, password) {
  const response = await request.post('/api/v1/auth/login/', {
    data: { username, password },
    headers: await csrfHeaders(request),
  })
  expect(response.status(), `API login as ${username}`).toBe(200)
}

async function currentUsername(page) {
  const response = await page.request.get('/api/v1/auth/state/')
  if (!response.ok()) return null
  const data = await response.json()
  return data.authenticated ? data.user?.username ?? null : null
}

// UI login; returns immediately when the session (e.g. from storageState) is already that user.
async function login(page, username = ADMIN.username, password = ADMIN.password) {
  if ((await currentUsername(page)) === username) return
  await page.context().clearCookies()
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.locator('input[name="username"]').fill(username)
  await page.locator('input[name="password"]').fill(password)
  const loginResponse = page.waitForResponse((resp) => resp.url().includes('/api/v1/auth/login/'))
  await page.locator('button[type="submit"]').click()
  expect((await loginResponse).status(), `UI login as ${username}`).toBe(200)
  await expect(page.locator('input[name="username"]')).toHaveCount(0)
}

async function loginAs(page, role) {
  const user = SEED_USERS[role]
  if (!user) throw new Error(`Unknown seeded role: ${role}`)
  await login(page, user.username, user.password)
}

async function logout(page) {
  await page.context().clearCookies()
  await page.goto('/', { waitUntil: 'domcontentloaded' })
}

async function postAsCurrentUser(page, url, payload = {}) {
  const response = await page.request.post(url, { data: payload, headers: await csrfHeaders(page.request) })
  let data = null
  try {
    data = await response.json()
  } catch {
    data = null
  }
  return { ok: response.ok(), status: response.status(), data }
}

async function apiGet(page, url) {
  const response = await page.request.get(url)
  expect(response.ok(), `GET ${url}`).toBeTruthy()
  return response.json()
}

async function createUser(page, user) {
  const response = await postAsCurrentUser(page, '/api/v1/users/', user)
  expect(response.ok, `create user ${user.username}: ${JSON.stringify(response.data)}`).toBeTruthy()
  return response.data
}

// ──────────────────────────────────────────────────────────────────────────────────────────────
// Phase 2 helpers (WP4)
// ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * An independent API context authenticated as the given seeded role.  The context behaves like
 * "another device" — it is not affected by `page.route` or `setOffline` calls on the main page.
 * Dispose it when done: `const ctx = await apiAs('office'); try { … } finally { await ctx.dispose() }`
 *
 * The returned object exposes:
 *   ctx.request  — the APIRequestContext
 *   ctx.get / ctx.post / ctx.patch / ctx.delete  — wrappers with CSRF handling
 *   ctx.dispose()  — disposes the underlying request context
 */
async function apiAs(role) {
  const user = SEED_USERS[role]
  if (!user) throw new Error(`Unknown seeded role: ${role}`)
  const context = await playwrightRequest.newContext({
    storageState: { cookies: [], origins: [] },
  })
  try {
    await apiLogin(context, user.username, user.password)
  } catch (err) {
    await context.dispose()
    throw err
  }

  const write = (method) => async (url, data, options = {}) => context[method](url, {
    ...options,
    ...(data === undefined ? {} : { data }),
    headers: { ...(await csrfHeaders(context)), ...options.headers },
  })

  return {
    request: context,
    get: (url, opts) => context.get(url, opts),
    post: write('post'),
    patch: write('patch'),
    delete: write('delete'),
    dispose: () => context.dispose(),
  }
}

/**
 * Find a customer by their customer number, searching through all pages.
 * Returns the customer object or throws if not found.
 */
async function customerByNumber(request, customerNumber) {
  const response = await request.get(
    `/api/v1/customers/?search=${encodeURIComponent(customerNumber)}&page_size=200`,
  )
  expect(response.ok(), `GET customers search ${customerNumber}`).toBeTruthy()
  const body = await response.json()
  const results = body.results ?? body
  const customer = results.find((c) => c.customer_number === customerNumber)
  expect(customer, `customer ${customerNumber} not found`).toBeTruthy()
  return customer
}

/**
 * Temporarily change one or more app settings, run `fn`, then restore them.
 * `fn` receives the original settings object.
 *
 * Usage:
 *   await withSetting(page.request, { box_tare_kg: '6.000' }, async (original) => {
 *     // box_tare_kg is now 6.000 for the duration of fn
 *   })
 */
async function withSetting(request, changes, fn) {
  const headers = await csrfHeaders(request)
  const stored = await (await request.get('/api/v1/app-settings/')).json()
  const restore = Object.fromEntries(Object.keys(changes).map((k) => [k, stored[k] ?? null]))
  await request.patch('/api/v1/app-settings/', { data: changes, headers })
  try {
    return await fn(stored)
  } finally {
    await request.patch('/api/v1/app-settings/', { data: restore, headers: await csrfHeaders(request) })
  }
}

/**
 * Temporarily set the milling capacity to `n`, run `fn`, then restore it.
 *
 * Usage:
 *   await withCapacity(page.request, 2, async () => {
 *     // milling_capacity is 2 here; the seed normally keeps it at 1
 *   })
 */
async function withCapacity(request, capacity, fn) {
  return withSetting(request, { milling_capacity: capacity }, fn)
}

module.exports = {
  ADMIN,
  AUTH_DIR,
  SEED_USERS,
  apiAs,
  apiGet,
  apiLogin,
  createUser,
  csrfHeaders,
  customerByNumber,
  login,
  loginAs,
  logout,
  postAsCurrentUser,
  withCapacity,
  withSetting,
}
