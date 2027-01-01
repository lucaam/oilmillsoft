const { expect, request: playwrightRequest } = require('@playwright/test')
const path = require('path')

// Users created by `manage.py ensure_superuser` and `manage.py seed_e2e` (see dev/e2e/run.sh).
const ADMIN = { username: 'admin', password: 'admin123' }
const E2E_PASSWORD = process.env.OILMILL_E2E_PASSWORD || 'E2ePassword123!'
// The manual's seed (E2E_SEED=manuale) renames the accounts, so its screenshots show neutral usernames
// (oilmill_dev/seeding_manuale.py, MANUAL_USERNAMES).
const SEED_USERNAMES = process.env.E2E_SEED === 'manuale'
  ? { admin: 'amministratore', office: 'ufficio', tablet: 'tablet', forklift: 'mulettista', viewer: 'consultazione' }
  : { admin: 'e2e.admin', office: 'e2e.office', tablet: 'e2e.tablet', forklift: 'e2e.forklift', viewer: 'e2e.viewer' }
const SEED_USERS = Object.fromEntries(
  Object.entries(SEED_USERNAMES).map(([role, username]) => [role, { username, password: E2E_PASSWORD }]),
)

const AUTH_DIR = path.join(__dirname, '.auth')

/**
 * Returns CSRF headers for the given request context.
 *
 * @param {import('@playwright/test').APIRequestContext} request
 * @param {string|null} origin - Optional origin for the `Origin` header.
 *   Required for HTTPS requests made via a non-browser (Node.js) request context,
 *   because Django's CSRF middleware rejects HTTPS POSTs without Origin or Referer.
 *   Pass the scheme+host, e.g. 'https://pwa.e2e'.
 */
async function csrfHeaders(request, origin = null) {
  await request.get('/api/v1/auth/state/')
  const state = await request.storageState()
  const csrf = state.cookies.find((cookie) => cookie.name === 'csrftoken')
  const headers = csrf ? { 'X-CSRFToken': csrf.value } : {}
  if (origin) {
    headers.Origin = origin
    headers.Referer = `${origin}/`
  }
  return headers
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

// Signs the page out: the cookies go only once the previous page is gone. The backend renews
// the session cookie on every answer (SESSION_SAVE_EVERY_REQUEST), so an answer of the old page
// still on its way (its queue reads, say) set the session back right after clearCookies, and
// the next page opened signed in as the previous user (RIC-5: tablet, then viewer). Leaving for
// about:blank first cancels what the old page was still loading.
async function signOut(page) {
  await page.goto('about:blank')
  await page.context().clearCookies()
}

// UI login; returns immediately when the session (e.g. from storageState) is already that user.
async function login(page, username = ADMIN.username, password = ADMIN.password) {
  if ((await currentUsername(page)) === username) return
  await signOut(page)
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
  await signOut(page)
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
// Multi-role session helpers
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
 * Temporarily change one or more settings on `endpoint`, run `fn`, then restore them.
 * `fn` receives the original settings object.  Both PATCHes are asserted ok().
 *
 * The endpoint defaults to `/api/v1/app-settings/` (operational settings).
 * Use `/api/v1/weighing-settings/` for fields such as `box_tare_kg`.
 *
 * Usage:
 *   await withSetting(page.request, { milling_capacity: 2 }, async (original) => {
 *     // milling_capacity is 2 for the duration of fn
 *   })
 *   await withSetting(page.request, { box_tare_kg: '6.000' }, fn, '/api/v1/weighing-settings/')
 */
async function withSetting(request, changes, fn, endpoint = '/api/v1/app-settings/', origin = null) {
  const headers = await csrfHeaders(request, origin)
  const storedResp = await request.get(endpoint)
  expect(storedResp.ok(), `GET ${endpoint}`).toBeTruthy()
  const stored = await storedResp.json()
  const restore = Object.fromEntries(Object.keys(changes).map((k) => [k, stored[k] ?? null]))
  const setResp = await request.patch(endpoint, { data: changes, headers })
  expect(setResp.ok(), `PATCH ${endpoint} (set)`).toBeTruthy()
  try {
    return await fn(stored)
  } finally {
    const restoreResp = await request.patch(endpoint, { data: restore, headers: await csrfHeaders(request, origin) })
    expect(restoreResp.ok(), `PATCH ${endpoint} (restore)`).toBeTruthy()
  }
}

/**
 * Temporarily set the milling capacity to `n`, run `fn`, then restore it.
 * Uses `/api/v1/app-settings/` (operational settings).
 *
 * Usage:
 *   await withCapacity(page.request, 2, async () => {
 *     // milling_capacity is 2 here; the seed normally keeps it at 1
 *   })
 */
async function withCapacity(request, capacity, fn, origin = null) {
  return withSetting(request, { milling_capacity: capacity }, fn, '/api/v1/app-settings/', origin)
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
