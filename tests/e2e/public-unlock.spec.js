// G4 – Public unlock lockout and link regeneration.
// The seed has ticket #1 (Giuseppe D'Angelo, born 1975-03-15) in "queued" status.
// A wrong date triggers the lockout; the office regenerates the link; the old token is invalid
// and the new one works.
const { test, expect } = require('@playwright/test')
const { loginAs, csrfHeaders } = require('./authHelper')

// Throttle is raised to 1000/min in docker-compose.e2e.yml; UNLOCK_MAX_FAILURES=5 triggers
// after 5 bad attempts and UNLOCK_MAX_TOTAL_FAILURES=15 disables the link permanently.

test.describe('Sblocco pubblico: blocco e rigenerazione del link', () => {
  // Anonymous: public pages need no login.
  test.use({ storageState: { cookies: [], origins: [] } })

  test('G4: tentativi errati fino al blocco, poi il link viene rigenerato', async ({ page, browser }) => {
    // 6 lockout attempts + reissue step + old-token step + new-token step can exceed 30 s under load.
    test.setTimeout(60_000)

    // Find the public token for ticket #1 (Giuseppe D'Angelo).
    const queue = await (await page.request.get('/api/v1/public-queue/')).json()
    const ticket = queue.queue.find((item) => item.queue_number === 1)
    expect(ticket, 'ticket #1 in queue').toBeTruthy()
    const token = ticket.public_token
    expect(token, 'public_token present').toBeTruthy()

    const unlockUrl = `/public/unlock?t=${token}`

    await test.step('Wrong dates trigger a lockout after 5 attempts', async () => {
      // 5 wrong dates increment unlock_failures to 5 and set unlock_locked_until.
      // The backend returns "non corrisponde" (403) even on the 5th attempt; the lockout
      // message ("Troppi tentativi: riprova più tardi.") is returned on the NEXT attempt.
      for (let i = 0; i < 5; i++) {
        await page.goto(unlockUrl)
        await page.locator('[data-test-subj="public-unlock-birth-date"]').fill('1990-01-01')
        await page.locator('[data-test-subj="public-unlock-submit"]').click()
        await expect(page.locator('body')).toContainText(/non corrisponde/i)
      }
      // 6th attempt: the lockout is now active → different error message (429).
      await page.goto(unlockUrl)
      await page.locator('[data-test-subj="public-unlock-birth-date"]').fill('1990-01-01')
      await page.locator('[data-test-subj="public-unlock-submit"]').click()
      await expect(page.locator('body')).toContainText(/Troppi tentativi|riprova più tardi/i)
    })

    let newToken

    await test.step('The office reissues the link from an authenticated context', async () => {
      // Use a separate browser context so we do not inherit the anonymous storageState.
      const officeCtx = await browser.newContext({ storageState: { cookies: [], origins: [] } })
      const officePage = await officeCtx.newPage()
      try {
        await loginAs(officePage, 'office')
        // Find the weighing linked to ticket #1 (the first weighing of C0003).
        const weighingResp = await officePage.request.get('/api/v1/weighings/?customer__customer_number=C0003&page_size=50')
        expect(weighingResp.ok()).toBeTruthy()
        const weighings = (await weighingResp.json()).results ?? await weighingResp.json()
        // The weighing of C0003 (Giuseppe D'Angelo, ticket #1) is the one with source_ref e2e-W5.
        const weighing = weighings.find((w) => w.source_ref === 'e2e-W5')
        expect(weighing, 'weighing e2e-W5 for C0003').toBeTruthy()

        const reissueResp = await officePage.request.post(
          `/api/v1/weighings/${weighing.id}/reissue-public-link/`,
          { headers: await csrfHeaders(officePage.request) },
        )
        expect(reissueResp.ok(), 'reissue-public-link').toBeTruthy()
        const reissueBody = await reissueResp.json()
        const newUrl = reissueBody.public_weighing_url
        expect(newUrl, 'new public_weighing_url').toBeTruthy()
        newToken = new URL(newUrl).searchParams.get('t')
        expect(newToken, 'new token extracted').toBeTruthy()
      } finally {
        await officeCtx.close()
      }
    })

    await test.step('The old token now returns a not-found error (reissue replaced the token)', async () => {
      await page.goto(unlockUrl)
      // The unlock page always shows the form on load; validity is checked on submit.
      await page.locator('[data-test-subj="public-unlock-birth-date"]').fill('1990-01-01')
      await page.locator('[data-test-subj="public-unlock-submit"]').click()
      // After reissue(), the old token row no longer exists → 404 "Link non trovato."
      await expect(page.locator('body')).toContainText(/Link non trovato|not found|scaduto/i)
    })

    await test.step('The new token allows a correct unlock', async () => {
      await page.goto(`/public/unlock?t=${newToken}`)
      await page.locator('[data-test-subj="public-unlock-birth-date"]').fill('1975-03-15')
      await page.locator('[data-test-subj="public-unlock-submit"]').click()
      await expect(page.locator('body')).toContainText("Giuseppe D'Angelo")
    })
  })
})
