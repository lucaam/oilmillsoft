const { expect } = require('@playwright/test')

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

module.exports = {
  ADMIN,
  SEED_USERS,
  apiGet,
  apiLogin,
  createUser,
  csrfHeaders,
  login,
  loginAs,
  logout,
  postAsCurrentUser,
}
