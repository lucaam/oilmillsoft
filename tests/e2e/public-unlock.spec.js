// G4 – Public unlock lockout and link regeneration.
// Uses the dedicated G4 fixture: customer C0009 (Giovanna Quarti, born 1980-06-15),
// weighing e2e-WG4, ticket queue_number=6.  This fixture is NOT shared with other specs,
// because G4 mutates unlock_failures and replaces the public_token via reissue.
const { test, expect } = require('@playwright/test')
const { apiAs, loginAs, csrfHeaders } = require('./authHelper')
const { api } = require('./helpers/fase2')

// Throttle is raised to 1000/min in dev/e2e/compose.yml; UNLOCK_MAX_FAILURES=5 triggers
// after 5 bad attempts and UNLOCK_MAX_TOTAL_FAILURES=15 disables the link permanently.

test.describe('Sblocco pubblico: blocco e rigenerazione del link', () => {
  // Anonymous: public pages need no login.
  test.use({ storageState: { cookies: [], origins: [] } })

  test('G4: tentativi errati fino al blocco, poi il link viene rigenerato', async ({ page, browser }) => {
    // 6 lockout attempts + reissue step + old-token step + new-token step can exceed 30 s under load.
    test.setTimeout(60_000)

    // The receipt's link of the G4 weighing (ticket #6, Giovanna Quarti), as the office gives it
    // ("Rigenera link pubblico"): the TV's QR of the partita is another token, which unlocks nothing.
    const office = await apiAs('office')
    let token
    try {
      const client = api(office.request)
      const weighings = await client.getJson('/weighings/?customer__customer_number=C0009&page_size=50')
      const weighing = (weighings.results ?? weighings).find((item) => item.source_ref === 'e2e-WG4')
      expect(weighing, 'weighing e2e-WG4').toBeTruthy()
      token = await client.reissuePublicToken(weighing)
    } finally {
      await office.dispose()
    }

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
      // 6th attempt: use the CORRECT date to prove that lockout is count-based, not date-based.
      await page.goto(unlockUrl)
      await page.locator('[data-test-subj="public-unlock-birth-date"]').fill('1980-06-15')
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
        // Find the weighing linked to ticket #6 (the G4 fixture weighing of C0009).
        const weighingResp = await officePage.request.get('/api/v1/weighings/?customer__customer_number=C0009&page_size=50')
        expect(weighingResp.ok()).toBeTruthy()
        const weighings = (await weighingResp.json()).results ?? await weighingResp.json()
        // The weighing of C0009 (Giovanna Quarti, ticket #6) has source_ref e2e-WG4.
        const weighing = weighings.find((w) => w.source_ref === 'e2e-WG4')
        expect(weighing, 'weighing e2e-WG4 for C0009').toBeTruthy()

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
      await page.locator('[data-test-subj="public-unlock-birth-date"]').fill('1980-06-15')
      await page.locator('[data-test-subj="public-unlock-submit"]').click()
      // After reissue(), the old token row no longer exists → 404 "Link non trovato."
      await expect(page.locator('body')).toContainText(/Link non trovato|not found|scaduto/i)
    })

    await test.step('The new token allows a correct unlock', async () => {
      await page.goto(`/public/unlock?t=${newToken}`)
      await page.locator('[data-test-subj="public-unlock-birth-date"]').fill('1980-06-15')
      await page.locator('[data-test-subj="public-unlock-submit"]').click()
      await expect(page.locator('body')).toContainText('Giovanna Quarti')
    })
  })
})
