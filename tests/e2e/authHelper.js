const { expect } = require('@playwright/test')

async function postAsCurrentUser(page, url, payload = {}) {
  await page.request.get('/api/v1/auth/state/')
  const cookies = await page.context().cookies()
  const csrfCookie = cookies.find((cookie) => cookie.name === 'csrftoken')
  const response = await page.request.post(url, {
    data: payload,
    headers: csrfCookie ? { 'X-CSRFToken': csrfCookie.value } : undefined,
  })
  let data = null
  try {
    data = await response.json()
  } catch {
    data = null
  }
  return { ok: response.ok(), status: response.status(), data }
}

async function login(page, username = 'admin', password = 'admin123') {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('input[name="username"]', { timeout: 15000 }).catch(() => null)

  const loginForm = page.locator('input[name="username"]')
  if (await loginForm.count() === 0) {
    return
  }

  await page.fill('input[name="username"]', username)
  await page.fill('input[name="password"]', password)

  await Promise.all([
    page.waitForResponse((resp) => resp.url().includes('/api/v1/auth/login/') && resp.status() === 200, { timeout: 15000 }),
    page.click('button[type="submit"]'),
  ])

  await page.waitForResponse((resp) => resp.url().includes('/api/v1/auth/state/') && resp.status() === 200).catch(() => null)
  await page.waitForLoadState('networkidle').catch(() => null)
}

async function logout(page) {
  await page.context().clearCookies()
  await page.goto('/', { waitUntil: 'domcontentloaded' })
}

async function resetAndSeed(page) {
  const response = await postAsCurrentUser(page, '/api/v1/debug/reset-and-seed/', {})
  expect(response.ok).toBeTruthy()
}

async function createUser(page, user) {
  const response = await postAsCurrentUser(page, '/api/v1/users/', user)
  expect(response.ok).toBeTruthy()
  return response.data
}

module.exports = { login, logout, resetAndSeed, createUser }
