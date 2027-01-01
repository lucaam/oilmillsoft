const { test, expect, request: playwrightRequest } = require('@playwright/test')
const { ADMIN, apiAs, apiLogin, loginAs, withSetting } = require('./authHelper')
const { anonymousContext, api } = require('./helpers/fase2')
const { queueApi, ticketCard, withAdminCapacity } = require('./helpers/queue')
const { expectTouchTarget } = require('./helpers/weighings')

// WH-B, the online booking of the milling (docs/specs/parere-ondata-h.md §3): the office creates a
// booking and confirms it; the tablet checks a booking in and its partita lands in the queue; with
// the policy on, a visitor's public request is verified with the contact's code; a cancellation from
// the link after the notice is refused and the office cancels with a reason.
// The spec books on a line of its own (PRE2E, 8 t/8 h, a calendar open every hour of every day), made
// active for its tests and switched off afterwards: the other specs keep the seeded line L1 as the
// only active one. No SMS ever leaves: the channel points at 127.0.0.1:1, and the code is read from
// the development tools (POST /debug/booking-code/, oilmill_dev). Customers are WHBnn.

test.describe.configure({ timeout: 90_000 })

const LINE_CODE = 'PRE2E'
// a second line of the spec, active only while PR-5 needs two active lines besides the booking's
const SPARE_LINE_CODE = 'PRE2F'
const EVERY_HOUR = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => [day, [['00:00', '23:00']]]))
const UNREACHABLE_SMS = { notification_sms_enabled: true, notification_sms_webhook_url: 'http://127.0.0.1:1/sms' }
const EMPTY_STORAGE = { cookies: [], origins: [] }
// "2026-11-29" of the mill (Europe/Rome), `offset` days from today
const millDay = (offset = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86_400_000))

async function ok(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

// The spec's line, active, with its calendar (as e2e.admin: the lines are the ADMINS')
async function bookingLine() {
  const admin = await apiAs('admin')
  try {
    const client = api(admin.request)
    let line = (await client.getJson('/processing-lines/')).find((item) => item.code === LINE_CODE)
    if (!line) {
      line = await ok(await client.post('/processing-lines/', {
        code: LINE_CODE, name: 'Linea prenotazioni E2E', extraction_system: 'centrifuge_3ph', capacity_t_per_8h: '8.00',
      }), 'create the booking line')
    } else if (!line.is_active) {
      line = await ok(await client.patch(`/processing-lines/${line.id}/`, { is_active: true }), 'activate the booking line')
    }
    let calendar = (await client.getJson('/booking/calendars/')).find((item) => item.line_id === line.id)
    if (!calendar) {
      calendar = await ok(await client.post('/booking/calendars/', { line_id: line.id, slot_minutes: 60, weekly_hours: EVERY_HOUR }), 'create the calendar')
    } else if (!calendar.is_active) {
      calendar = await ok(await client.patch(`/booking/calendars/${calendar.id}/`, { is_active: true }), 'activate the calendar')
    }
    return { line, calendar }
  } finally {
    await admin.dispose()
  }
}

// the line `code` active or not (made when missing), as e2e.admin; its previous state
async function setLineActive(code, active) {
  const admin = await apiAs('admin')
  try {
    const client = api(admin.request)
    let found = (await client.getJson('/processing-lines/')).find((item) => item.code === code)
    if (!found) {
      found = await ok(await client.post('/processing-lines/', {
        code, name: `Linea ${code} E2E`, extraction_system: 'centrifuge_3ph', capacity_t_per_8h: '8.00',
      }), `create line ${code}`)
    }
    if (found.is_active !== active) found = await ok(await client.patch(`/processing-lines/${found.id}/`, { is_active: active }), `line ${code} active=${active}`)
    return found
  } finally {
    await admin.dispose()
  }
}

async function switchLineOff() {
  const admin = await apiAs('admin')
  try {
    const client = api(admin.request)
    const line = (await client.getJson('/processing-lines/')).find((item) => item.code === LINE_CODE)
    if (line?.is_active) await ok(await client.patch(`/processing-lines/${line.id}/`, { is_active: false }), 'switch the booking line off')
    await ok(await client.patch('/admin-policy/booking/', { booking_enabled: false }), 'switch the booking off')
  } finally {
    await admin.dispose()
  }
}

// the first slot of the line not over yet, today or else tomorrow: { starts_at, day }
async function nextSlot(client, line) {
  for (const offset of [0, 1]) {
    const day = millDay(offset)
    const data = await client.getJson(`/booking/slots/?line=${line.id}&from=${day}&to=${day}`)
    const slot = data.results.find((item) => !item.past && !item.closed)
    if (slot) return { ...slot, day, offset }
  }
  throw new Error('no slot today or tomorrow')
}

// A customer in a CustomerPicker (the subject is on its input): search by number, pick the option.
async function pickCustomer(page, container, subject, customerNumber) {
  await container.locator(`[data-test-subj="${subject}"]`).fill(customerNumber)
  await page.getByRole('listbox').getByRole('option', { name: new RegExp(customerNumber) }).click()
}

async function officeBooking(client, line, fields) {
  return ok(await client.post('/booking/bookings/', { line_id: line.id, estimated_kg: '300', confirm: true, ...fields }), 'office booking')
}

async function openFromList(page, code) {
  await page.locator('[data-test-subj="bookings-tab-list"]').click()
  const search = page.locator('[data-test-subj="bookings-list-search"]')
  await search.fill(code)
  await search.press('Enter')
  await page.locator(`[data-test-subj="booking-row-${code}"]`).click()
  const flyout = page.locator('[data-test-subj="booking-flyout"]')
  await expect(flyout).toBeVisible()
  return flyout
}

let line = null

test.beforeAll(async () => {
  ({ line } = await bookingLine())
})

test.afterAll(async () => {
  await switchLineOff()
})

test.describe('Prenotazioni', () => {
  test("PR-1: l'ufficio crea una prenotazione da confermare e la conferma", async ({ page }) => {
    await loginAs(page, 'office')
    const customer = await api(page).createCustomer('WHB')
    await page.goto('/bookings')
    await expect(page.locator('[data-test-subj="bookings-page"]')).toBeVisible()
    await page.locator('[data-test-subj="bookings-new"]').click()
    const flyout = page.locator('[data-test-subj="booking-new-flyout"]')
    await expect(flyout).toBeVisible()
    await flyout.locator('[data-test-subj="booking-new-line"]').selectOption(String(line.id))
    const day = millDay(2)
    await flyout.locator('[data-test-subj="booking-new-day"]').fill(day)
    const slotSelect = flyout.locator('[data-test-subj="booking-new-slot"]')
    // the flyout first lists today's slots: wait for the 09:00 of the day chosen (its value is the
    // slot's start), else an early run reads today's 09:00 and the list changes under it
    const nineOfDay = slotSelect.locator(`option[value^="${day}T09:00"]`)
    await expect(nineOfDay, 'the 09:00 slot of the day chosen').toHaveCount(1)
    await slotSelect.selectOption(await nineOfDay.getAttribute('value'))
    await flyout.locator('[data-test-subj="booking-new-kg"]').fill('300')
    await pickCustomer(page, flyout, 'booking-new-customer', customer.customer_number)
    await flyout.locator('[data-test-subj="booking-new-confirm-now"] input').uncheck() // waits for the office's confirmation
    const created = page.waitForResponse((response) => response.url().endsWith('/api/v1/booking/bookings/') && response.request().method() === 'POST')
    await flyout.locator('[data-test-subj="booking-new-save"]').click()
    const booking = await (await created).json()
    expect(booking.status).toBe('pending_verification')
    await expect(flyout.locator('[data-test-subj="booking-new-created"]')).toContainText(booking.code)
    await expect(flyout.locator('[data-test-subj="booking-new-link"]')).toContainText('/public/booking/manage?t=')
    await flyout.locator('[data-test-subj="booking-new-close"]').click()

    const detail = await openFromList(page, booking.code)
    await expect(detail.locator('[data-test-subj="booking-flyout-status"]')).toHaveAttribute('data-status', 'pending_verification')
    await expect(detail.locator('[data-test-subj="booking-flyout-details"]')).toContainText(customer.customer_number)
    await detail.locator('[data-test-subj="booking-flyout-confirm"]').click()
    await expect(detail.locator('[data-test-subj="booking-flyout-status"]')).toHaveAttribute('data-status', 'confirmed')
    const stored = await api(page).getJson(`/booking/bookings/${booking.id}/`)
    expect([stored.status, stored.customer.customer_number, stored.estimated_kg]).toEqual(['confirmed', customer.customer_number, '300.000'])
  })

  test('PR-3: con la prenotazione accesa la richiesta pubblica si conferma con il codice del contatto', async ({ page, browser }) => {
    await loginAs(page, 'admin')
    const client = api(page)
    await ok(await client.post('/booking/privacy-notices/', { title: 'Informativa prenotazioni E2E', body_it: 'Testo di prova dell\'informativa.' }), 'privacy notice')
    // a maximum only: the page says it alone, never «Da — a …»
    const calendar = (await client.getJson('/booking/calendars/')).find((item) => item.line_id === line.id)
    const limitsBefore = { min_kg: calendar.min_kg ?? null, max_kg: calendar.max_kg ?? null }
    await ok(await client.patch(`/booking/calendars/${calendar.id}/`, { min_kg: null, max_kg: '5000' }), 'a maximum of kilos on the calendar')
    try {
      await page.goto('/admin_policies')
      await page.locator('[data-test-subj="admin-policies-tab-booking"]').click()
      const panel = page.locator('[data-test-subj="policy-booking-panel"]')
      await expect(panel).toBeVisible()
      const enabled = panel.locator('[data-test-subj="policy-booking-booking_enabled"] input')
      if (!(await enabled.isChecked())) await enabled.click()
      await panel.locator('[data-test-subj="policy-booking-save"]').click()
      // the confirmation is a toast
      await expect(page.locator('[data-test-subj="policy-booking-saved"]')).toBeVisible()

      // the seeded superuser changes the SMS channel (the mill's settings) and reads the code (the
      // development tools), from a context of its own
      const superuser = await playwrightRequest.newContext({ storageState: EMPTY_STORAGE })
      await apiLogin(superuser, ADMIN.username, ADMIN.password)
      try {
        await withSetting(superuser, UNREACHABLE_SMS, async () => {
          const visitor = await anonymousContext(browser)
          try {
            const pub = await visitor.newPage()
            await pub.goto('/public/booking')
            await expect(pub.locator('[data-test-subj="public-booking-notice"]')).toContainText('Testo di prova')
            await pub.locator('[data-test-subj="public-booking-line"]').selectOption(String(line.id))
            await expect(pub.getByText(/^(Fino a|Up to) 5[.,]?000 kg\.$/)).toBeVisible()
            await pub.locator('[data-test-subj="public-booking-day"]').fill(millDay(2))
            await pub.locator('[data-test-subj="public-booking-slot-10:00"]').click()
            await pub.locator('[data-test-subj="public-booking-kg"]').fill('250')
            await pub.locator('[data-test-subj="public-booking-name"]').fill('Visitatore Prova')
            await pub.locator('[data-test-subj="public-booking-phone"]').fill('+39 333 999 8877')
            // without the privacy notice read, the page says so under it and focuses it
            await pub.locator('[data-test-subj="public-booking-submit"]').click()
            await expect(pub.locator('[data-test-subj="public-booking-privacy-error"]')).toBeVisible()
            await expect(pub.locator('[data-test-subj="public-booking-privacy"] input')).toBeFocused()
            await pub.locator('[data-test-subj="public-booking-privacy"] input').check()
            const requested = pub.waitForResponse((response) => response.url().endsWith('/api/v1/public/booking/') && response.request().method() === 'POST')
            await pub.locator('[data-test-subj="public-booking-submit"]').click()
            const answer = await requested
            expect(answer.status()).toBe(201)
            const created = await answer.json()
            expect([created.status, created.awaiting, created.verification]).toEqual(['pending_verification', 'code', { channel: 'sms' }])
            const { code } = created
            expect(code).toMatch(/^PR-[0-9A-Z]{4}$/)
            await expect(pub).toHaveURL(/\/public\/booking\/manage\?t=/)
            await expect(pub.locator('[data-test-subj="public-manage-verify"]')).toContainText('+39 *** *** 77')
            await expect(pub.locator('[data-test-subj="public-manage-status"]')).toHaveAttribute('data-status', 'pending_verification')
            await expect(pub.locator('[data-test-subj="public-manage-code"]')).toContainText(code)
            // the page shows no name and no contact in clear
            await expect(pub.locator('body')).not.toContainText('Visitatore')
            await expect(pub.locator('body')).not.toContainText('9998877')

            const issued = await ok(await api(superuser).post('/debug/booking-code/', { code }), 'the code of the booking')
            await pub.locator('[data-test-subj="public-booking-code"]').fill(issued.verification_code)
            await pub.locator('[data-test-subj="public-booking-verify"]').click()
            await expect(pub.locator('[data-test-subj="public-manage-status"]')).toHaveAttribute('data-status', 'confirmed')
            await expect(pub.locator('[data-test-subj="public-manage-verify"]')).toHaveCount(0)
            await expect(pub.locator('[data-test-subj="public-booking-cancel"]')).toBeVisible() // still in time to cancel

            const rows = await client.getJson(`/booking/bookings/?search=${code}`)
            expect(rows.results.map((item) => [item.code, item.status, item.source])).toEqual([[code, 'confirmed', 'public']])
          } finally {
            await visitor.close()
          }
        })
      } finally {
        await superuser.dispose()
      }
    } finally {
      // the calendar's limits as they were, whatever failed above
      await ok(await client.patch(`/booking/calendars/${calendar.id}/`, limitsBefore), 'the calendar with its limits again')
    }
  })

  test("PR-4: annullare dal link dopo il preavviso è rifiutato; l'ufficio annulla con un motivo", async ({ page, browser }) => {
    await loginAs(page, 'office')
    const client = api(page)
    const slot = await nextSlot(client, line)
    const booking = await officeBooking(client, line, { starts_at: slot.starts_at, contact_name: 'Annullo Tardi', contact_phone: '+39 333 111 2233' })
    const token = new URL(booking.manage_url).searchParams.get('t')
    const visitor = await anonymousContext(browser)
    try {
      const pub = await visitor.newPage()
      await pub.goto(`/public/booking/manage?t=${encodeURIComponent(token)}`)
      await expect(pub.locator('[data-test-subj="public-manage-status"]')).toHaveAttribute('data-status', 'confirmed')
      await expect(pub.locator('[data-test-subj="public-manage-code"]')).toContainText(booking.code)
      await expect(pub.locator('[data-test-subj="public-booking-cancel"]')).toHaveCount(0) // past the notice of 6 hours
      const refused = await pub.request.post(`/api/v1/public/booking/${encodeURIComponent(token)}/cancel/`, { data: {} })
      expect(refused.status()).toBe(409)
      expect((await refused.json()).code).toBe('booking_cancel_cutoff')
    } finally {
      await visitor.close()
    }

    await page.goto('/bookings')
    const detail = await openFromList(page, booking.code)
    await detail.locator('[data-test-subj="booking-flyout-cancel"]').click()
    const modal = page.locator('[data-test-subj="booking-cancel-modal"]')
    // without a reason the cancellation asks for one and sends nothing
    await modal.locator('[data-test-subj="booking-cancel-confirm"]').click()
    await expect(modal.locator('[data-test-subj="booking-cancel-reason"]')).toHaveAttribute('aria-invalid', 'true')
    await modal.locator('[data-test-subj="booking-cancel-reason"]').fill('Cliente al telefono: rinvia')
    await modal.locator('[data-test-subj="booking-cancel-confirm"]').click()
    await expect(detail.locator('[data-test-subj="booking-flyout-status"]')).toHaveAttribute('data-status', 'cancelled_by_mill')
    expect((await client.getJson(`/booking/bookings/${booking.id}/`)).cancel_reason).toBe('Cliente al telefono: rinvia')
  })

  test('PR-5: una partita prenotata su una linea spenta si avvia scegliendo la linea, senza la prenotazione preselezionata', async ({ page }) => {
    const office = await apiAs('office')
    let ticketId = null
    try {
      const client = api(office.request)
      const customer = await client.createCustomer('WHB')
      await client.createValidatedWeighing({ customer, grossKg: 320 })
      const slot = await nextSlot(client, line)
      const booking = await officeBooking(client, line, { starts_at: slot.starts_at, customer_id: customer.id, contact_name: 'Linea Spenta' })
      const checked = await ok(await client.post(`/booking/bookings/${booking.id}/check-in/`, {}), 'check-in')
      ticketId = checked.queue_ticket.id
      expect((await queueApi(office).ticket(ticketId)).booking).toMatchObject({ code: booking.code, line_id: line.id })

      // the booking's line switched off, two others active: the start asks the line
      await setLineActive(LINE_CODE, false)
      const spare = await setLineActive(SPARE_LINE_CODE, true)
      const first = (await client.getJson('/processing-lines/?active=true')).find((item) => item.code !== SPARE_LINE_CODE)
      expect(first, 'another active line').toBeTruthy()
      await withAdminCapacity(2, async () => {
        await loginAs(page, 'office')
        await page.goto('/queue')
        await ticketCard(page, ticketId).locator('[data-test-subj="queue-action-milling"]').click()
        const dialog = page.locator('[data-test-subj="queue-line-dialog"]')
        await expect(dialog).toBeVisible()
        await expect(dialog.locator('[data-test-subj="queue-line-booking-off"]')).toBeVisible()
        await expect(dialog.locator(`[data-test-subj="queue-line-option-${spare.id}"]`)).toBeVisible()
        await expect(dialog.locator('[data-test-subj="queue-line-option-default"] input')).not.toBeChecked()
        await expect(dialog.locator('[data-test-subj="queue-line-option-default"]')).toContainText(/Non indicata|Not stated/)
        await expect(dialog.locator('[data-test-subj="queue-line-confirm"]')).toBeDisabled()
        await dialog.locator(`[data-test-subj="queue-line-option-${first.id}"] input`).check()
        const started = page.waitForResponse((response) => response.url().endsWith(`/api/v1/queue-tickets/${ticketId}/set-status/`))
        await dialog.locator('[data-test-subj="queue-line-confirm"]').click()
        const answer = await started
        expect(answer.status(), await answer.text()).toBe(200)
        expect(JSON.parse(answer.request().postData())).toMatchObject({ status: 'milling', line_id: first.id })
        await expect(dialog).toHaveCount(0)
        expect((await queueApi(office).ticket(ticketId)).batch.line).toMatchObject({ id: first.id })
      })
    } finally {
      // each restore on its own: one that fails never leaves a line switched off for the next tests
      const restores = [
        () => (ticketId ? queueApi(office).dispose(ticketId) : null),
        () => office.dispose(),
        () => setLineActive(SPARE_LINE_CODE, false),
        () => setLineActive(LINE_CODE, true),
      ]
      for (const restore of restores) {
        try {
          await restore()
        } catch (error) {
          console.warn('PR-5: a restore failed', error)
        }
      }
    }
  })
})

test.describe('Prenotazioni sul tablet @tablet', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true })

  test("@tablet PR-2: il tablet registra l'arrivo con bersagli da 48 px e la partita entra in coda", async ({ page }) => {
    const office = await apiAs('office')
    let booking = null
    let customer = null
    let slot = null
    try {
      const client = api(office.request)
      customer = await client.createCustomer('WHB')
      await client.createValidatedWeighing({ customer, grossKg: 310 })
      slot = await nextSlot(client, line)
      booking = await officeBooking(client, line, { starts_at: slot.starts_at, customer_id: customer.id, contact_name: 'Arrivo Tablet' })
      expect(booking.status).toBe('confirmed')
    } finally {
      await office.dispose()
    }

    await loginAs(page, 'tablet')
    await page.goto('/bookings')
    await expect(page.locator('[data-test-subj="bookings-page"]')).toBeVisible()
    await expect(page.locator('[data-test-subj="bookings-tab-calendars"]')).toHaveCount(0)
    if (slot.offset > 0) await page.locator('[data-test-subj="bookings-day-next"]').tap()
    const row = page.locator(`[data-test-subj="bookings-day-row-${booking.code}"]`)
    await expect(row).toBeVisible()
    const checkIn = page.locator(`[data-test-subj="bookings-checkin-${booking.code}"]`)
    await expectTouchTarget(checkIn, 'check-in')
    await checkIn.tap()
    const modal = page.locator('[data-test-subj="booking-checkin-modal"]')
    await expect(modal).toBeVisible()
    await expect(modal.locator('[data-test-subj="booking-checkin-unmatched"]')).toHaveCount(0) // the booking's own customer
    const confirm = modal.locator('[data-test-subj="booking-checkin-confirm"]')
    await expectTouchTarget(confirm, 'check-in confirm')
    const answer = page.waitForResponse((response) => response.url().endsWith(`/api/v1/booking/bookings/${booking.id}/check-in/`))
    await confirm.tap()
    const checked = await (await answer).json()
    expect(checked.status).toBe('converted')
    expect(checked.customer.customer_number).toBe(customer.customer_number)
    expect(checked.queue_ticket).toBeTruthy()
    expect(checked.queue_ticket.status).toBe('queued')
    await expect(page.locator(`[data-test-subj="bookings-day-status-${booking.code}"]`)).toHaveText(/Diventata partita|Became a partita/)

    await page.goto('/queue')
    const card = ticketCard(page, checked.queue_ticket.id)
    await expect(card).toBeVisible()
    await expect(card).toContainText(customer.customer_number)
  })
})
