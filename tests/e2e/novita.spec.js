const { test, expect } = require('@playwright/test')
const { apiAs, login, loginAs, postAsCurrentUser } = require('./authHelper')

// The news of the versions in the shell. The E2E stack runs a development build, with no
// /novita.json and no release version: the tests serve the file and give /auth/state/ a release
// version, while the version seen is the backend's own.
const RELEASE = '0.6.1'
const NEWS = {
  versions: [
    { version: '0.6.1', date: '2027-01-02', items: ['Nel menu utente si vede la versione del gestionale.', 'Il PIN & la <ricevuta> restano testo.'] },
    { version: '0.6.0', date: '2026-12-30', items: ['Le email degli avvisi dicono che serve il PIN della ricevuta.'] },
    { version: '0.5.4', date: '2026-12-20', items: ['Le pesate si correggono dalla lista.'] },
  ],
}
const BANNER_TITLE = new RegExp(`^(Novità della versione|What's new in version) ${RELEASE.replaceAll('.', '\\.')}$`)
const PASSWORD = 'Password123!'

// the server's own answer, as a release would give it
async function asRelease(page) {
  await page.route('**/api/v1/auth/state/', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    if (data.app) data.app = { ...data.app, version: RELEASE, commit: 'e2e0601' }
    await route.fulfill({ response, json: data })
  })
}

const serveNews = (page) => page.route('**/novita.json', (route) => route.fulfill({ json: NEWS }))

const isSeenVersionPost = (response) => response.url().endsWith('/api/v1/auth/seen-version/') && response.request().method() === 'POST'

// The stored version only moves forward: each test signs in as a person created for it, who has
// seen no version yet, and the admin removes it at the end.
async function asNewPerson(page, role, run) {
  const admin = await apiAs('admin')
  try {
    const username = `novita.${role}.${Date.now().toString().slice(-6)}`
    const created = await admin.post('/api/v1/users/', { username, password: PASSWORD, first_name: 'Nora', last_name: 'Versioni', email: `${username}@example.com`, role })
    expect(created.ok(), `create ${username}: ${await created.text()}`).toBeTruthy()
    const person = await created.json()
    try {
      await login(page, username, PASSWORD)
      await run()
    } finally {
      const removed = await admin.delete(`/api/v1/users/${person.id}/delete/`)
      expect(removed.ok(), `delete ${username}`).toBeTruthy()
    }
  } finally {
    await admin.dispose()
  }
}

// measured until it holds: the banner can still be laying out
async function expectTouchTarget(locator, what) {
  await expect(locator, what).toBeInViewport()
  await expect.poll(async () => {
    const box = await locator.boundingBox()
    return box ? Math.min(box.height, box.width) : 0
  }, { message: `${what}: at least 48×48 px` }).toBeGreaterThanOrEqual(48)
}

test.describe('Novità della versione', () => {
  test("l'ufficio vede le novità dopo la versione vista, le apre e le chiude: ricaricando il banner non torna", async ({ page }) => {
    await asNewPerson(page, 'office', async () => {
      // the previous release seen: the banner has what came after it
      expect((await postAsCurrentUser(page, '/api/v1/auth/seen-version/', { version: '0.5.4' })).status).toBe(204)
      await asRelease(page)
      await serveNews(page)
      await page.goto('/dashboard')

      const banner = page.getByTestId('novita-banner')
      await expect(banner.getByText(BANNER_TITLE)).toBeVisible()
      await banner.getByTestId('novita-banner-open').click()
      const dialog = page.getByTestId('novita-dialog')
      await expect(dialog.getByTestId('novita-version-0.6.1')).toBeVisible()
      await expect(dialog.getByTestId('novita-version-0.6.0')).toContainText('Le email degli avvisi dicono che serve il PIN della ricevuta.')
      await expect(dialog.getByTestId('novita-version-0.5.4')).toHaveCount(0)
      await expect(dialog.getByText('Il PIN & la <ricevuta> restano testo.')).toBeVisible()
      await expect(dialog.getByTestId('novita-dialog-all')).toHaveAttribute('href', '/manuale/novita/')

      const recorded = page.waitForResponse(isSeenVersionPost)
      await dialog.getByTestId('novita-dialog-close').click()
      const answer = await recorded
      expect(answer.status()).toBe(204)
      expect(answer.request().postDataJSON()).toEqual({ version: RELEASE })
      await expect(dialog).toBeHidden()
      await expect(banner).toHaveCount(0)
      const state = await (await page.request.get('/api/v1/auth/state/')).json()
      expect(state.app.seen_version).toBe(RELEASE)

      const newsRead = page.waitForResponse('**/novita.json')
      await page.reload()
      await newsRead
      // the file is read again: the menu offers the news, the banner stays away
      await page.getByTestId('shell-user-menu').click()
      await page.getByTestId('shell-novita').click()
      await expect(dialog.getByTestId('novita-version-0.6.1')).toBeVisible()
      await expect(banner).toHaveCount(0)
    })
  })

  // the stack's dev server answers its index.html for a file it does not have; nginx of the web
  // image answers 404
  for (const [server, answer] of [['del server di sviluppo', null], ['404 di nginx', { status: 404, contentType: 'text/html', body: 'Not Found' }]]) {
    test(`senza il file delle novità (${server}) la shell non mostra né banner né errori`, async ({ page }) => {
      // a person who has seen no version: with the file, the latest news would show
      await loginAs(page, 'office')
      await asRelease(page)
      if (answer) await page.route('**/novita.json', (route) => route.fulfill(answer))
      const posts = []
      page.on('response', (response) => {
        if (isSeenVersionPost(response)) posts.push(response)
      })
      const newsRead = page.waitForResponse('**/novita.json')
      await page.goto('/dashboard')
      const missing = await newsRead
      const type = missing.headers()['content-type'] ?? ''
      expect(missing.status() === 404 || type.startsWith('text/html'), `${missing.status()} ${type}`).toBe(true)

      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.getByTestId('shell-user-menu').click()
      await expect(page.getByTestId('shell-app-version')).toContainText(RELEASE)
      await expect(page.getByTestId('shell-novita')).toHaveCount(0)
      await expect(page.getByTestId('novita-banner')).toHaveCount(0)
      await expect(page.getByTestId('toast')).toHaveCount(0)
      expect(posts).toEqual([])
    })
  }
})

test.describe('Novità della versione sul tablet @tablet', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true })

  test('@tablet una persona nuova vede le ultime versioni con novità, con bersagli da 48 px', async ({ page }) => {
    await asNewPerson(page, 'tablet', async () => {
      await asRelease(page)
      await serveNews(page)
      await page.goto('/queue')

      const banner = page.getByTestId('novita-banner')
      await expect(banner.getByText(BANNER_TITLE)).toBeVisible()
      await expectTouchTarget(banner.getByTestId('novita-banner-open'), 'Vedi')
      await expectTouchTarget(banner.getByTestId('novita-banner-dismiss'), 'Chiudi')
      await banner.getByTestId('novita-banner-open').tap()
      const dialog = page.getByTestId('novita-dialog')
      await expect(dialog.getByTestId('novita-version-0.6.1')).toBeVisible()
      // no version seen yet: the latest ones up to the current, not only the current
      await expect(dialog.locator('[data-test-subj^="novita-version-"]')).toHaveCount(3)
      await expectTouchTarget(dialog.getByTestId('novita-dialog-close'), 'Chiudi in the dialog')
      await expectTouchTarget(dialog.getByTestId('novita-dialog-all'), 'Tutte le novità')

      const recorded = page.waitForResponse(isSeenVersionPost)
      await dialog.getByTestId('novita-dialog-x').tap()
      expect((await recorded).request().postDataJSON()).toEqual({ version: RELEASE })
      await expect(banner).toHaveCount(0)
      // the opener is gone: the focus goes to the user menu
      await expect(page.getByTestId('shell-user-menu')).toBeFocused()

      await page.getByTestId('shell-user-menu').tap()
      await expectTouchTarget(page.getByTestId('shell-novita'), 'Novità in the user menu')
    })
  })
})
