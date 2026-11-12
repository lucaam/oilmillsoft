const { test, expect } = require('@playwright/test')
const { csrfHeaders, login } = require('./authHelper')

// Users management (A3, A4 of the catalog in fase-2-ux-offline.md §4.2). Moved unchanged from
// shell-admin.spec.js in WP0.

// A row is found by search, not by position: other specs and the seed add accounts that sort
// before it and push it past the first page. The box is left before acting on the row: its
// blur re-renders the table, which would swallow a click on the row in the same moment.
async function searchFor(page, text) {
  const search = page.locator('[data-test-subj="data-table-search"]')
  await search.fill(text)
  await search.blur()
}

test.describe('Users', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test('users page supports create role change disable reset password and delete', async ({ page }) => {
    const suffix = Date.now().toString().slice(-6)
    const username = `pw.user.${suffix}`

    await test.step('Create a user', async () => {
      await page.goto('/users')
      await page.locator('[data-test-subj="users-new"]').click()
      await page.locator('[data-test-subj="users-create-username"]').fill(username)
      await page.locator('[data-test-subj="users-create-password"]').fill('Password123!')
      await page.locator('[data-test-subj="users-create-submit"]').click()
      await searchFor(page, username)
      await expect(page.locator('tbody tr', { hasText: username })).toBeVisible()
    })

    await test.step('Change role and disable the user', async () => {
      const row = page.locator('tbody tr', { hasText: username }).first()
      await row.locator('select').first().selectOption('office')
      await expect(row.locator('select').first()).toHaveValue('office')
      await page.reload()
      // search once the list is loaded: a query typed while it loads is not applied
      await expect(page.locator('tbody tr', { hasText: 'e2e.admin' })).toBeVisible()
      await searchFor(page, username)
      await expect(page.locator('tbody tr', { hasText: username }).first().locator('select').first()).toHaveValue('office')
      await row.getByRole('button', { name: /Attivo|Active/i }).click()
      await expect(row).toContainText(/Disabilitato|Disabled/i)
    })

    await test.step('Reset password for the user', async () => {
      const row = page.locator('tbody tr', { hasText: username }).first()
      await row.getByRole('button', { name: /Reimposta password|Reset password/ }).click()
      await page.locator('[data-test-subj="users-reset-new-password"]').fill('Password456!')
      await page.getByRole('button', { name: /Aggiorna password|Update password/i }).click()
      await expect(page.locator('[data-test-subj="users-reset-submit"]')).toHaveCount(0)
    })

    await test.step('Delete the user', async () => {
      const row = page.locator('tbody tr', { hasText: username }).first()
      await row.getByRole('button', { name: /Elimina utente|Delete user/i }).click()
      await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
      await expect(page.locator('tbody tr', { hasText: username })).toHaveCount(0)
    })
  })

  test("l'eliminazione multipla segnala quelle rifiutate e completa le altre", async ({ page }) => {
    const suffix = Date.now().toString().slice(-6)
    const api = page.request
    const headers = await csrfHeaders(api)
    const created = []
    for (const name of ['bulk.a', 'bulk.b']) {
      const response = await api.post('/api/v1/users/', { data: { username: `${name}.${suffix}`, password: 'Password123!', role: 'viewer' }, headers })
      expect(response.ok()).toBeTruthy()
      created.push(await response.json())
    }
    await page.goto('/users')
    for (const user of created) {
      await page.locator('tbody tr', { hasText: user.username }).locator('input[type="checkbox"]').check()
    }
    // meanwhile another office PC deletes one of them: that deletion answers 404
    expect((await api.delete(`/api/v1/users/${created[0].id}/delete/`, { headers })).status()).toBeLessThan(300)

    await page.locator('[data-test-subj="users-bulk-delete"]').click()
    await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
    await expect(page.locator('.euiToast')).toContainText(/Eliminazioni non riuscite: 1|Deletions that failed: 1/)
    await expect(page.locator('.euiToast')).toContainText('Utente non trovato.')
    await expect(page.locator('tbody tr', { hasText: created[1].username })).toHaveCount(0)
    expect((await (await api.get('/api/v1/users/')).json()).some((user) => user.id === created[1].id)).toBe(false)
  })
})
