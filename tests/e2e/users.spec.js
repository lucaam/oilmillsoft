const { test, expect, request: playwrightRequest } = require('@playwright/test')
const { csrfHeaders, login, loginAs } = require('./authHelper')
const { openRowMenu, undoLast } = require('./helpers/lists')

// Users management: A3, A4 and A6 of the catalog (docs/specs/fase-2-ux-offline.md §4.2).
// A row is found by search: other specs and the seed add accounts that sort before it.

async function searchFor(page, text) {
  await page.locator('[data-test-subj="data-table-search"]').fill(text)
}

const userRow = (page, username) => page.locator(`[data-test-subj="users-row-${username}"]`)

async function usersByName(request) {
  const response = await request.get('/api/v1/users/')
  expect(response.ok()).toBeTruthy()
  return Object.fromEntries((await response.json()).map((user) => [user.username, user]))
}

// A login from a fresh device: the HTTP status of POST /auth/login/
async function loginStatus(username, password) {
  const context = await playwrightRequest.newContext({ storageState: { cookies: [], origins: [] } })
  try {
    const response = await context.post('/api/v1/auth/login/', { data: { username, password }, headers: await csrfHeaders(context) })
    return response.status()
  } finally {
    await context.dispose()
  }
}

async function deleteUser(request, username) {
  const user = (await usersByName(request))[username]
  if (user) await request.delete(`/api/v1/users/${user.id}/delete/`, { headers: await csrfHeaders(request) })
}

async function changeRole(page, username, roleLabel) {
  await userRow(page, username).locator('[data-test-subj="users-change-role"]').click()
  const modal = page.locator('[data-test-subj="users-role-modal"]')
  await expect(modal).toBeVisible()
  await expect(modal.locator('[data-test-subj="users-role-confirm"]')).toBeDisabled() // nothing chosen yet
  await modal.getByLabel(roleLabel, { exact: true }).check({ force: true })
  await expect(modal.locator('[data-test-subj="users-role-summary"]')).toBeVisible()
  await modal.locator('[data-test-subj="users-role-confirm"]').click()
  await expect(modal).toHaveCount(0)
}

test.describe('Users', () => {
  test('A3: crea, cambia ruolo dalla modale, reimposta la password (vale la nuova, non la vecchia), disattiva ed elimina', async ({ page }) => {
    await login(page)
    const suffix = Date.now().toString().slice(-6)
    const username = `pw.user.${suffix}`
    try {
      await test.step('Create a user', async () => {
        await page.goto('/users')
        await page.locator('[data-test-subj="users-new"]').click()
        await page.locator('[data-test-subj="users-create-username"]').fill(username)
        await page.locator('[data-test-subj="users-create-password"]').fill('Password123!')
        await page.locator('[data-test-subj="users-create-submit"]').click()
        await searchFor(page, username)
        await expect(userRow(page, username)).toBeVisible()
      })

      await test.step('Change the role from the modal', async () => {
        await changeRole(page, username, 'Office')
        await expect(userRow(page, username)).toContainText(/Office|Ufficio/)
        expect((await usersByName(page.request))[username].role).toBe('office')
        await page.reload()
        await searchFor(page, username)
        await expect(userRow(page, username)).toContainText(/Office|Ufficio/)
      })

      await test.step('Reset the password: the new one works, the old one no more', async () => {
        await openRowMenu(userRow(page, username))
        await page.locator('[data-test-subj="users-reset-password"]').click()
        await page.locator('[data-test-subj="users-reset-new-password"]').fill('Password456!')
        await page.locator('[data-test-subj="users-reset-submit"]').click()
        await expect(page.locator('[data-test-subj="users-reset-modal"]')).toHaveCount(0)
        expect(await loginStatus(username, 'Password456!')).toBe(200)
        expect(await loginStatus(username, 'Password123!')).toBe(401)
      })

      await test.step('Disable the user (confirmation first)', async () => {
        await openRowMenu(userRow(page, username))
        await page.locator('[data-test-subj="users-deactivate"]').click()
        await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
        await expect(userRow(page, username)).toContainText(/Disabled|Disabilitato/)
        expect((await usersByName(page.request))[username].is_active).toBe(false)
      })

      await test.step('Delete the user', async () => {
        await openRowMenu(userRow(page, username))
        await page.locator('[data-test-subj="users-delete"]').click()
        await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
        await expect(userRow(page, username)).toHaveCount(0)
        expect((await usersByName(page.request))[username]).toBeUndefined()
      })
    } finally {
      await deleteUser(page.request, username)
    }
  })

  test("A4: l'eliminazione multipla segnala quelle rifiutate e completa le altre", async ({ page }) => {
    await login(page)
    const suffix = Date.now().toString().slice(-6)
    const api = page.request
    const headers = await csrfHeaders(api)
    const created = []
    try {
      for (const name of ['bulk.a', 'bulk.b']) {
        const response = await api.post('/api/v1/users/', { data: { username: `${name}.${suffix}`, password: 'Password123!', role: 'viewer' }, headers })
        expect(response.ok()).toBeTruthy()
        created.push(await response.json())
      }
      await page.goto('/users')
      await searchFor(page, `.${suffix}`)
      for (const user of created) {
        await userRow(page, user.username).locator('input[type="checkbox"]').check()
      }
      // meanwhile another office PC deletes one of them: that deletion answers 404
      expect((await api.delete(`/api/v1/users/${created[0].id}/delete/`, { headers })).status()).toBeLessThan(300)

      await page.locator('[data-test-subj="users-bulk-delete"]').click()
      await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
      await expect(page.locator('[data-test-subj="toast"]')).toContainText(/Eliminazioni non riuscite: 1|Deletions that failed: 1/)
      // the server's detail for an Italian user, the translation of its code (not_found) for any other:
      // the E2E browser is English
      await expect(page.locator('[data-test-subj="toast"]')).toContainText(/Utente non trovato\.|Not found: it may have been deleted\./)
      await expect(userRow(page, created[1].username)).toHaveCount(0)
      expect((await usersByName(api))[created[1].username]).toBeUndefined()
    } finally {
      for (const user of created) await deleteUser(api, user.username)
    }
  })

  test("A6: l'amministratore non vede Superuser, non elimina sé stesso e annulla creazione, ruolo e attivazione", async ({ page }) => {
    await loginAs(page, 'admin')
    const suffix = Date.now().toString().slice(-6)
    const first = `undo.a.${suffix}`
    const second = `undo.b.${suffix}`
    try {
      await page.goto('/users')
      await searchFor(page, 'e2e.admin')
      const own = userRow(page, 'e2e.admin')
      await expect(own.locator('[data-test-subj="users-you"]')).toBeVisible()
      await test.step('Oneself: no role change, no deletion', async () => {
        await expect(own.locator('[data-test-subj="users-change-role"]')).toBeDisabled()
        await openRowMenu(own)
        await expect(page.locator('[data-test-subj="users-delete"]')).toBeDisabled()
        await expect(page.locator('[data-test-subj="users-deactivate"]')).toBeDisabled()
        await page.keyboard.press('Escape')
      })

      await test.step('Creation, without the superuser role, then its undo', async () => {
        await page.locator('[data-test-subj="users-new"]').click()
        const roles = await page.locator('[data-test-subj="users-create-role"] option').evaluateAll((options) => options.map((option) => option.value))
        expect(roles).toEqual(['admin', 'office', 'tablet', 'forklift', 'viewer'])
        await page.locator('[data-test-subj="users-create-username"]').fill(first)
        await page.locator('[data-test-subj="users-create-password"]').fill('Password123!')
        await page.locator('[data-test-subj="users-create-submit"]').click()
        await searchFor(page, first)
        await expect(userRow(page, first)).toBeVisible()
        expect((await usersByName(page.request))[first]).toBeDefined()
        expect((await undoLast(page)).ok()).toBeTruthy()
        await expect.poll(async () => (await usersByName(page.request))[first]).toBeUndefined()
      })

      await test.step('Role change, then its undo', async () => {
        const response = await page.request.post('/api/v1/users/', { data: { username: second, password: 'Password123!', role: 'viewer' }, headers: await csrfHeaders(page.request) })
        expect(response.ok()).toBeTruthy()
        await page.reload()
        await searchFor(page, second)
        await userRow(page, second).locator('[data-test-subj="users-change-role"]').click()
        const modal = page.locator('[data-test-subj="users-role-modal"]')
        await expect(modal.locator('[data-test-subj="users-role-options"]')).toBeVisible()
        await expect(modal.getByLabel('Superuser', { exact: true })).toHaveCount(0)
        await page.locator('[data-test-subj="users-role-cancel"]').click()
        await changeRole(page, second, 'Tablet')
        expect((await usersByName(page.request))[second].role).toBe('tablet')
        expect((await undoLast(page)).ok()).toBeTruthy()
        await expect.poll(async () => (await usersByName(page.request))[second].role).toBe('viewer')
      })

      await test.step('Disabling, then its undo', async () => {
        await searchFor(page, second)
        await openRowMenu(userRow(page, second))
        await page.locator('[data-test-subj="users-deactivate"]').click()
        await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
        await expect.poll(async () => (await usersByName(page.request))[second].is_active).toBe(false)
        expect((await undoLast(page)).ok()).toBeTruthy()
        await expect.poll(async () => (await usersByName(page.request))[second].is_active).toBe(true)
      })
    } finally {
      await deleteUser(page.request, first)
      await deleteUser(page.request, second)
    }
  })
})
