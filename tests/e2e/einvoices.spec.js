const fs = require('fs')
const { test, expect } = require('@playwright/test')
const { apiAs, loginAs } = require('./authHelper')
const { creditsApi } = require('./helpers/credits')
const { openEdit } = require('./helpers/customers')
const { dismissToasts } = require('./helpers/lists')
const { MILL_VAT, einvoicesApi } = require('./helpers/einvoices')
const { pickCustomer } = require('./helpers/weighings')

// WG-F, e-invoicing (docs/specs/parere-ondata-g.md §3): the office bills a milled partita from the
// page (draft, checks, header, generation with the series' number), downloads the FatturaPA XML,
// marks it sent by hand, imports the SdI's delivery receipt and hands the courtesy copy over
// (F-01, F-02, F-11); a free invoice for a customer without CAP is blocked by the checks until
// the customer is completed (F-04), and the customer's FatturaPA tab saves the recipient code; a
// draft dated before the series' last invoice is held by the checks (date_before_previous) until
// it is dated after it, while a TD01 of a partita paid the day before is dated by default as the
// series' last invoice (the warning date_after_effettuazione, the effettuazione in the file's
// Causale) and a free deferred draft made immediate keeps its date; the administrator issues the credit note TD04 of a delivered invoice
// (F-05) and, after a rejection with its errors, generates the file again, then voids it and
// issues the invoice that replaces it (F-10); the mill's FatturaPA data,
// the e-invoicing policy and the RT's commercial document with its POS mismatch (F-17). The
// adapter is the manual one: nothing is sent to any provider. Each test makes its own customers
// (WGFE<nn>) and sets the mill's FatturaPA data for its duration only.

test.describe.configure({ timeout: 180_000 })

// "104.00" -> /104[.,]00/: an amount in either language; the field's name in either
const POSTAL_CODE = /CAP|Postal code/
const amountPattern = (value) => new RegExp(String(value).replace('.', '[.,]'))
// "2026-11-26" -> "2026-11-25": the day before an ISO day, on the calendar alone
const dayBefore = (day) => {
  const moment = new Date(`${day}T12:00:00Z`)
  moment.setUTCDate(moment.getUTCDate() - 1)
  return moment.toISOString().slice(0, 10)
}
// two consecutive days of one year, the later not after today: today and yesterday, or on 1 January
// (the series start again) the last two days of the year before
const twoDaysOfOneYear = (today) => {
  const yesterday = dayBefore(today)
  const later = yesterday.slice(0, 4) === today.slice(0, 4) ? today : yesterday
  return { later, earlier: dayBefore(later) }
}
const post = (path) => (response) => response.request().method() === 'POST' && response.url().endsWith(`/api/v1${path}`)

async function withAdmin(fn) {
  const admin = await apiAs('admin')
  try {
    const e = einvoicesApi(admin.request)
    return await e.withMill(() => fn(e, admin))
  } finally {
    await admin.dispose()
  }
}

const flyoutOf = (page) => page.locator('[data-test-subj="einvoice-flyout"]')

// A click on a button the global toasts may cover (the flyouts' footers, the bottom of a page): the
// toasts of the office's events (a customer changed, a payment recorded) are dismissed first
async function press(page, locator) {
  await dismissToasts(page)
  await locator.click()
}
const statusOf = (page) => flyoutOf(page).locator('[data-test-subj="einvoice-status"]')

// the generation of the open draft, confirmed: its answer
async function generate(page) {
  const flyout = flyoutOf(page)
  await expect(flyout.locator('[data-test-subj="einvoice-generate"]')).toBeEnabled()
  await press(page, flyout.locator('[data-test-subj="einvoice-generate"]'))
  const generated = page.waitForResponse((response) => response.request().method() === 'POST' && /\/api\/v1\/einvoices\/\d+\/generate\/$/.test(response.url()))
  await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
  const response = await generated
  expect(response.status()).toBe(200)
  expect(response.request().headers()['idempotency-key']).toBeTruthy()
  await expect(statusOf(page)).toHaveText(/^(Generata|Generated)$/)
  return response.json()
}

test.describe('Fatturazione elettronica', () => {
  test("l'ufficio fattura una partita: bozza, controlli, numero, XML, invio a mano, consegna e copia di cortesia", async ({ page }) => {
    await withAdmin(async (e) => {
      const customer = await e.customer()
      const ticket = await e.closedPartita(customer)
      await loginAs(page, 'office')
      await page.goto('/einvoices')
      await expect(page.locator('[data-test-subj="einvoice-manual-notice"]')).toBeVisible()

      let draft
      await test.step('A draft from the partita: the summary of its charges, the courtesy copy warned', async () => {
        await page.locator('[data-test-subj="einvoice-new-open"]').click()
        const create = page.locator('[data-test-subj="einvoice-new"]')
        await pickCustomer(page, create, customer.customer_number, { picker: 'einvoice-new-customer' })
        await create.locator(`[data-test-subj="einvoice-new-ticket-${ticket.id}"]`).check()
        const created = page.waitForResponse(post('/einvoices/'))
        await press(page, create.locator('[data-test-subj="einvoice-new-save"]'))
        const response = await created
        expect(response.status()).toBe(201)
        expect(response.request().headers()['idempotency-key']).toBeTruthy()
        expect(response.request().postDataJSON()).toEqual({ source: 'partita', document_type: 'TD01', ticket_ids: [ticket.id] })
        draft = await response.json()
        expect(draft).toMatchObject({ status: 'draft', number: null, document_type: 'TD01', customer_id: customer.id })
        const flyout = flyoutOf(page)
        await expect(statusOf(page)).toHaveText(/^(Bozza|Draft)$/)
        await expect(page).toHaveURL(new RegExp(`einvoice=${draft.id}`))
        // the description is the server's (Italian, as in the file), editable while a draft
        await expect(flyout.locator('[data-test-subj="einvoice-line-description-1"]')).toHaveValue(new RegExp(`partita n\\. ${ticket.queue_number} `))
        await expect(flyout.locator('[data-test-subj="einvoice-total"]')).toContainText(amountPattern(draft.total_amount))
        await expect(flyout.locator('[data-test-subj="einvoice-checks-errors"]')).toHaveCount(0)
        await expect(flyout.locator('[data-test-subj="einvoice-check-courtesy_copy_required"]')).toBeVisible()
      })

      await test.step('The header is saved, only what changed', async () => {
        const flyout = flyoutOf(page)
        await flyout.locator('[data-test-subj="einvoice-form-notes"]').fill('Molitura conto terzi')
        await expect(flyout.locator('[data-test-subj="einvoice-generate"]')).toBeDisabled()
        const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith(`/api/v1/einvoices/${draft.id}/`))
        await press(page, flyout.locator('[data-test-subj="einvoice-save"]'))
        const response = await saved
        expect(response.status()).toBe(200)
        expect(response.request().postDataJSON()).toEqual({ notes: 'Molitura conto terzi' })
      })

      let invoice
      await test.step('Generated: the number of the series, the file named for the SdI, then immutable', async () => {
        invoice = await generate(page)
        expect(invoice.number_text).toMatch(/^A\/\d+$/)
        expect(invoice.file_name).toMatch(new RegExp(`^IT${MILL_VAT}_\\w{5}\\.xml$`))
        const flyout = flyoutOf(page)
        await expect(flyout.locator('[data-test-subj="einvoice-flyout-title"]')).toContainText(invoice.number_text)
        await expect(flyout.locator('[data-test-subj="einvoice-file-name"]')).toHaveText(invoice.file_name)
        await expect(flyout.locator('[data-test-subj="einvoice-save"]')).toHaveCount(0)
        await expect(flyout.locator('[data-test-subj="einvoice-delete"]')).toHaveCount(0)
        // a generated invoice never changes: the API says so too
        expect((await e.client.patch(`/einvoices/${invoice.id}/`, { notes: 'x' })).status()).toBe(409)
      })

      await test.step('The XML: FPR12, its number, 0000000 with the customer\'s tax code', async () => {
        const download = page.waitForEvent('download')
        await press(page, flyoutOf(page).locator('[data-test-subj="einvoice-download-xml"]'))
        const file = await download
        expect(file.suggestedFilename()).toBe(invoice.file_name)
        const xml = fs.readFileSync(await file.path(), 'utf8')
        expect(xml).toContain('<FormatoTrasmissione>FPR12</FormatoTrasmissione>')
        expect(xml).toContain(`<Numero>${invoice.number_text}</Numero>`)
        expect(xml).toContain('<CodiceDestinatario>0000000</CodiceDestinatario>')
        expect(xml).toContain('<CodiceFiscale>RSSMRA80A01H501U</CodiceFiscale>')
        expect(xml).toContain(`<ImportoTotaleDocumento>${invoice.total_amount}</ImportoTotaleDocumento>`)
      })

      await test.step('Sent by hand with the SdI id', async () => {
        const flyout = flyoutOf(page)
        await flyout.locator('[data-test-subj="einvoice-sdi-id"]').fill('4410325')
        const sent = page.waitForResponse(post(`/einvoices/${invoice.id}/mark-sent/`))
        await press(page, flyout.locator('[data-test-subj="einvoice-mark-sent"]'))
        expect((await sent).request().postDataJSON()).toEqual({ sdi_id: '4410325' })
        await expect(statusOf(page)).toHaveText(/^(Inviata|Sent)$/)
      })

      await test.step('The delivery receipt (RC) certifies the partita', async () => {
        const flyout = flyoutOf(page)
        await press(page, flyout.locator('[data-test-subj="einvoice-import-receipt"]'))
        const modal = page.locator('[data-test-subj="einvoice-receipts-modal"]')
        await modal.locator('[data-test-subj="einvoice-receipts-file"]').setInputFiles({
          name: `${invoice.file_name.replace('.xml', '')}_RC_001.xml`, mimeType: 'application/xml',
          buffer: e.receiptXml('RC', invoice.file_name, { hash: e.currentHash(invoice) }),
        })
        const imported = page.waitForResponse(post('/einvoices/receipts/'))
        await press(page, modal.locator('[data-test-subj="einvoice-receipts-send"]'))
        expect((await imported).status()).toBe(201)
        const result = modal.locator('[data-test-subj="einvoice-receipt-result-0"]')
        await expect(result).toHaveAttribute('data-ok', 'true')
        await expect(result).toContainText(/Consegnata|Delivered/)
        await modal.locator('[data-test-subj="einvoice-receipts-close"]').click()
        await expect(statusOf(page)).toHaveText(/^(Consegnata|Delivered)$/)
        await expect(flyout.locator('[data-test-subj="einvoice-receipts"]')).toContainText(/Ricevuta di consegna|Delivery receipt/)
        await expect(flyout.locator('[data-test-subj="einvoice-fiscal-document"]')).toContainText(/Certifica|Certifies/)
        expect((await e.client.getJson(`/fiscal-documents/${invoice.fiscal_document_id}/`)).certifies).toBe(true)
      })

      await test.step('The courtesy copy: the PDF, then handed over', async () => {
        const flyout = flyoutOf(page)
        const download = page.waitForEvent('download')
        await press(page, flyout.locator('[data-test-subj="einvoice-pdf"]'))
        expect((await download).suggestedFilename()).toMatch(/\.pdf$/)
        await press(page, flyout.locator('[data-test-subj="einvoice-courtesy-done"]'))
        const given = page.waitForResponse(post(`/einvoices/${invoice.id}/courtesy-copy/`))
        await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
        expect((await given).status()).toBe(200)
        await expect(flyout.locator('[data-test-subj="einvoice-courtesy-done"]')).toHaveCount(0)
      })

      await test.step('The issued tab lists it, delivered', async () => {
        await page.locator('[data-test-subj="einvoice-flyout"] [data-test-subj="drawer-close"]').click()
        await page.locator('[data-test-subj="einvoice-tab-issued"]').click()
        const row = page.locator(`[data-test-subj="einvoice-row-${invoice.id}"]`)
        await expect(row).toContainText(invoice.number_text)
        await expect(row.locator('[data-test-subj="einvoice-row-status"]')).toHaveText(/^(Consegnata|Delivered)$/)
        await expect(row.locator('[data-test-subj="einvoice-row-courtesy"]')).toHaveCount(0)
      })
    })
  })

  test("l'ufficio completa i dati del cliente: senza CAP la fattura libera non si genera, con il CAP e il codice destinatario sì", async ({ page }) => {
    await withAdmin(async (e, admin) => {
      const customer = await e.customer({ postal_code: '' })
      await loginAs(page, 'office')

      await test.step('The customer\'s FatturaPA tab names what is missing and saves the recipient code', async () => {
        await page.goto('/customers')
        await openEdit(page, customer.customer_number)
        await page.locator('[data-test-subj="einvoice-customer-tab"]').click()
        const panel = page.locator('[data-test-subj="einvoice-customer-panel"]')
        await expect(panel.locator('[data-test-subj="einvoice-customer-missing"]')).toContainText(POSTAL_CODE)
        await expect(panel.locator('[data-test-subj="einvoice-customer-channel"]')).toContainText('0000000')
        await panel.locator('[data-test-subj="einvoice-customer-sdi_recipient_code"]').fill('m5uxcr1')
        const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith(`/api/v1/customers/${customer.id}/`))
        await press(page, panel.locator('[data-test-subj="einvoice-customer-save"]'))
        const response = await saved
        expect(response.status()).toBe(200)
        expect(response.request().postDataJSON()).toEqual({ sdi_recipient_code: 'M5UXCR1' })
        expect(response.request().headers()['if-match']).toBe(`"${customer.version}"`)
        await expect(panel.locator('[data-test-subj="einvoice-customer-channel"]')).toContainText('M5UXCR1')
        const checked = page.waitForResponse(post(`/einvoices/customers/${customer.id}/check/`))
        await press(page, panel.locator('[data-test-subj="einvoice-customer-checked"]'))
        expect((await checked).status()).toBe(200)
        await expect(panel.locator('[data-test-subj="einvoice-customer-checked-at"]')).not.toHaveText(/^(Mai|Never)$/)
        await press(page, page.locator('[data-test-subj="customer-form-cancel"]'))
      })

      let draft
      await test.step('A free invoice: gross lines at 4 %, refused while the CAP is missing', async () => {
        await page.goto('/einvoices')
        await page.locator('[data-test-subj="einvoice-new-open"]').click()
        const create = page.locator('[data-test-subj="einvoice-new"]')
        await create.locator('[data-test-subj="einvoice-new-source-free"]').click()
        await pickCustomer(page, create, customer.customer_number, { picker: 'einvoice-new-customer' })
        await create.locator('[data-test-subj="einvoice-line-0-description"]').fill('Stoccaggio olio in fusti')
        await create.locator('[data-test-subj="einvoice-line-0-quantity"]').fill('2')
        await create.locator('[data-test-subj="einvoice-line-0-unit"]').fill('mesi')
        await create.locator('[data-test-subj="einvoice-line-0-price"]').fill('10,40')
        await create.locator('[data-test-subj="einvoice-line-0-rate"]').fill('4')
        const created = page.waitForResponse(post('/einvoices/'))
        await press(page, create.locator('[data-test-subj="einvoice-new-save"]'))
        const response = await created
        expect(response.status()).toBe(201)
        expect(response.request().postDataJSON()).toEqual({
          source: 'free', document_type: 'TD01', customer_id: customer.id, prices_include_vat: true,
          lines: [{ description: 'Stoccaggio olio in fusti', quantity: '2', unit: 'mesi', unit_price: '10.40', vat_rate: '4' }],
        })
        draft = await response.json()
        expect(draft).toMatchObject({ taxable_amount: '20.00', vat_amount: '0.80', total_amount: '20.80' })
        const flyout = flyoutOf(page)
        await expect(flyout.locator('[data-test-subj="einvoice-check-customer_data_incomplete"]')).toContainText(POSTAL_CODE)
        await expect(flyout.locator('[data-test-subj="einvoice-generate"]')).toBeDisabled()
        // the API refuses it too, and no number is taken
        const refused = await e.client.post(`/einvoices/${draft.id}/generate/`, {})
        expect(refused.status()).toBe(400)
        expect((await refused.json()).code).toBe('customer_data_incomplete')
      })

      await test.step('With the CAP the checks pass and the invoice goes to the recipient code', async () => {
        expect((await admin.patch(`/api/v1/customers/${customer.id}/`, { postal_code: '70033' })).ok()).toBeTruthy()
        const flyout = flyoutOf(page)
        await press(page, flyout.locator('[data-test-subj="einvoice-recheck"]'))
        await expect(flyout.locator('[data-test-subj="einvoice-checks-ok"]')).toBeVisible()
        const invoice = await generate(page)
        expect(invoice.recipient_snapshot.channel).toEqual({ recipient_code: 'M5UXCR1', pec: '' })
        await expect(flyout.locator('[data-test-subj="einvoice-facts"]')).toContainText('M5UXCR1')
        await expect(flyout.locator('[data-test-subj="einvoice-courtesy-done"]')).toHaveCount(0)
      })
    })
  })

  test("l'amministratore emette la nota di credito di una fattura consegnata, e rigenera e poi annulla una fattura scartata", async ({ page }) => {
    await withAdmin(async (e) => {
      const customer = await e.customer()
      const ticket = await e.closedPartita(customer)
      // dated today: the partita's effettuazione (yesterday) would precede the invoices of today
      // in the series (409 date_before_previous)
      const invoice = await e.issue(await e.draft({ source: 'partita', ticket_ids: [ticket.id], issued_on: e.today() }))
      await e.importReceipt(invoice, 'RC')
      const free = await e.issue(await e.draft({
        source: 'free', customer_id: customer.id, lines: [{ description: 'Lavaggio olive', unit_price: '20.80', vat_rate: '4.00' }],
      }))
      await e.importReceipt(free, 'NS', { errors: [['00305', 'IdFiscaleIVA del cessionario non valido']] })
      await loginAs(page, 'admin')

      await test.step('The credit note TD04 names the original and is generated', async () => {
        await page.goto(`/einvoices?tab=issued&einvoice=${invoice.id}`)
        await expect(statusOf(page)).toHaveText(/^(Consegnata|Delivered)$/)
        await press(page, flyoutOf(page).locator('[data-test-subj="einvoice-credit-note"]'))
        const modal = page.locator('[data-test-subj="einvoice-credit-note-modal"]')
        await modal.locator('[data-test-subj="einvoice-credit-note-reason"]').fill('Prezzo della molitura errato')
        const created = page.waitForResponse(post(`/einvoices/${invoice.id}/credit-note/`))
        await modal.locator('[data-test-subj="einvoice-credit-note-confirm"]').click()
        const response = await created
        expect(response.status()).toBe(201)
        const note = await response.json()
        expect(note).toMatchObject({ document_type: 'TD04', source: 'credit_note', status: 'draft', corrects_id: invoice.id, total_amount: invoice.total_amount })
        await expect(page).toHaveURL(new RegExp(`einvoice=${note.id}`))
        await expect(flyoutOf(page).locator('[data-test-subj="einvoice-link-corrects"]')).toContainText(invoice.number_text)
        const generated = await generate(page)
        expect(generated.number_text).toMatch(/^A\/\d+$/)
        // an issued invoice has one credit note only
        expect((await e.client.post(`/einvoices/${invoice.id}/credit-note/`, { reason: 'Una seconda nota di credito' })).status()).toBe(409)
      })

      await test.step('A rejection: its errors, a new file with the same number and date', async () => {
        await page.goto(`/einvoices?tab=rejected&einvoice=${free.id}`)
        const flyout = flyoutOf(page)
        await expect(statusOf(page)).toHaveText(/^(Scartata dallo SdI|Rejected by the SdI)$/)
        await expect(flyout.locator('[data-test-subj="einvoice-receipt-errors"]')).toContainText('00305')
        await press(page, flyout.locator('[data-test-subj="einvoice-regenerate"]'))
        const regenerated = page.waitForResponse(post(`/einvoices/${free.id}/regenerate/`))
        await page.locator('[data-test-subj="confirmModalConfirmButton"]').click()
        const body = await (await regenerated).json()
        expect(body).toMatchObject({ status: 'generated', number_text: free.number_text, issued_on: free.issued_on })
        expect(body.file_name).not.toBe(free.file_name)
        await expect(statusOf(page)).toHaveText(/^(Generata|Generated)$/)
        await expect(flyout.locator('[data-test-subj^="einvoice-transmission-download-"]')).toHaveCount(2)
      })

      await test.step('Rejected again, the administrator voids it with a reason', async () => {
        await e.importReceipt(free, 'NS', { errors: [['00305', 'IdFiscaleIVA del cessionario non valido']] })
        await page.reload()
        const flyout = flyoutOf(page)
        await expect(statusOf(page)).toHaveText(/^(Scartata dallo SdI|Rejected by the SdI)$/)
        await press(page, flyout.locator('[data-test-subj="einvoice-discard"]'))
        const modal = page.locator('[data-test-subj="einvoice-discard-modal"]')
        await modal.locator('[data-test-subj="einvoice-discard-reason"]').fill('Partita IVA del cliente da correggere')
        const discarded = page.waitForResponse(post(`/einvoices/${free.id}/discard/`))
        await modal.locator('[data-test-subj="einvoice-discard-confirm"]').click()
        expect((await discarded).status()).toBe(200)
        await expect(statusOf(page)).toHaveText(/^(Annullata dopo lo scarto|Voided after the rejection)$/)
        await expect(flyout.locator('[data-test-subj="einvoice-discard"]')).toHaveCount(0)
      })

      await test.step('The voided invoice is replaced: a new free draft of its customer that names it, linked both ways', async () => {
        await press(page, flyoutOf(page).locator('[data-test-subj="einvoice-replace"]'))
        const create = page.locator('[data-test-subj="einvoice-new"]')
        await expect(create.locator('[data-test-subj="einvoice-new-source-free"]')).toHaveAttribute('aria-pressed', 'true')
        await expect(create.locator('[data-test-subj="einvoice-new-replaces"]')).toHaveValue(String(free.id))
        await create.locator('[data-test-subj="einvoice-line-0-description"]').fill('Lavaggio olive')
        await create.locator('[data-test-subj="einvoice-line-0-quantity"]').fill('1')
        await create.locator('[data-test-subj="einvoice-line-0-price"]').fill('20,80')
        await create.locator('[data-test-subj="einvoice-line-0-rate"]').fill('4')
        const created = page.waitForResponse(post('/einvoices/'))
        await press(page, create.locator('[data-test-subj="einvoice-new-save"]'))
        const response = await created
        expect(response.status()).toBe(201)
        expect(response.request().postDataJSON()).toMatchObject({ source: 'free', customer_id: customer.id, replaces_id: free.id })
        const replacement = await response.json()
        expect(replacement).toMatchObject({ status: 'draft', replaces: { id: free.id, status: 'discarded', number_text: free.number_text } })
        await expect(flyoutOf(page).locator('[data-test-subj="einvoice-link-replaces"]')).toContainText(free.number_text)
        await page.goto(`/einvoices?tab=rejected&einvoice=${free.id}`)
        await expect(flyoutOf(page).locator(`[data-test-subj="einvoice-link-replaced-by-${replacement.id}"]`)).toBeVisible()
        await expect(flyoutOf(page).locator('[data-test-subj="einvoice-replace"]')).toHaveCount(0)
        // a second replacement of the same invoice is refused while the first one lives
        const again = await e.client.post('/einvoices/', {
          source: 'free', customer_id: customer.id, replaces_id: free.id, lines: [{ description: 'Lavaggio olive', unit_price: '20.80', vat_rate: '4.00' }],
        })
        expect(again.status()).toBe(409)
        expect(await again.json()).toMatchObject({ code: 'already_replaced', field: 'replaces_id', einvoice_id: replacement.id })
      })

      await test.step('The administrator filters the invoices on a member\'s behalf, which the server shows them', async () => {
        await page.goto('/einvoices?tab=all')
        await expect(page.locator('[data-test-subj="einvoice-filter-series"] option[value="AS"]')).toHaveCount(1)
        const filter = page.locator('[data-test-subj="einvoice-filter-source"]')
        await expect(filter.locator('option[value="member_settlement"]')).toHaveCount(1)
        const byMembers = page.waitForResponse((response) => response.url().includes('/api/v1/einvoices/?')
          && new URL(response.url()).searchParams.get('source') === 'member_settlement')
        await filter.selectOption('member_settlement')
        expect((await byMembers).status()).toBe(200)
        const memberRows = (await (await page.request.get('/api/v1/einvoices/?source=member_settlement')).json()).results
        expect(memberRows.filter((row) => row.source !== 'member_settlement')).toEqual([])
      })
    })
  })

  test("una fattura emessa si annulla solo con la nota di credito degli amministratori, mai dai documenti fiscali", async ({ page }) => {
    await withAdmin(async (e) => {
      const customer = await e.customer()
      const invoice = await e.issue(await e.draft({
        source: 'free', customer_id: customer.id, lines: [{ description: 'Servizio', unit_price: '10.40', vat_rate: '4.00' }],
      }))
      await e.importReceipt(invoice, 'RC')
      await loginAs(page, 'office')
      await page.goto(`/einvoices?tab=issued&einvoice=${invoice.id}`)
      await expect(statusOf(page)).toHaveText(/^(Consegnata|Delivered)$/)
      await expect(flyoutOf(page).locator('[data-test-subj="einvoice-download-xml"]')).toBeVisible()
      await expect(flyoutOf(page).locator('[data-test-subj="einvoice-credit-note"]')).toHaveCount(0)
      // its fiscal document is voided only by the credit note: the administrators' credits page
      // sends there instead of voiding it
      await loginAs(page, 'admin')
      await page.goto('/credits')
      await page.locator('[data-test-subj="credits-tab-documents"]').click()
      await page.locator('[data-test-subj="fiscal-filter-search"]').fill(invoice.number_text)
      const row = page.locator(`[data-test-subj="fiscal-row-${invoice.fiscal_document_id}"]`)
      await expect(row.locator('[data-test-subj="fiscal-badge-sdi"]')).toBeVisible()
      await expect(row.locator('[data-test-subj="fiscal-void"]')).toHaveCount(0)
      // the row knows the e-invoice it is (wave G: `einvoice_id`): the credit note opens on it
      await row.locator('[data-test-subj="fiscal-einvoice-credit-note"]').click()
      await expect(page).toHaveURL(new RegExp(`/einvoices\\?tab=issued&einvoice=${invoice.id}$`))
      await expect(statusOf(page)).toHaveText(/^(Consegnata|Delivered)$/)
      // and by hand the API refuses it (einvoice_credit_note_required), even to an administrator
      const voided = await e.client.post(`/fiscal-documents/${invoice.fiscal_document_id}/void/`, { void_kind: 'entry_error', reason: 'Prova di annullo' })
      expect(voided.status()).toBe(409)
      expect((await voided.json()).code).toBe('einvoice_credit_note_required')
    })
  })

  test("l'ufficio sceglie le partite tra le candidate: quella già in bozza la apre, l'altra la fattura con la data dell'effettuazione, e le ritrova cercando il cliente", async ({ page }) => {
    await withAdmin(async (e) => {
      const customer = await e.customer()
      const billed = await e.closedPartita(customer)
      const free = await e.closedPartita(customer)
      const other = await e.draft({ source: 'partita', ticket_ids: [billed.id] })
      await loginAs(page, 'office')
      await page.goto('/einvoices')
      const create = page.locator('[data-test-subj="einvoice-new"]')

      await test.step('The candidates of the server: the partita already in a draft cannot be chosen, it opens', async () => {
        await page.locator('[data-test-subj="einvoice-new-open"]').click()
        const listed = page.waitForResponse((response) => response.url().includes('/api/v1/einvoices/candidates/'))
        await pickCustomer(page, create, customer.customer_number, { picker: 'einvoice-new-customer' })
        const answer = await listed
        expect(answer.status()).toBe(200)
        expect(new URL(answer.url()).searchParams.get('customer_id')).toBe(String(customer.id))
        expect(new URL(answer.url()).searchParams.get('source')).toBe('partita')
        const rows = Object.fromEntries((await answer.json()).results.map((row) => [row.ticket_id, row]))
        expect(Object.keys(rows).map(Number).sort((a, b) => a - b)).toEqual([billed.id, free.id].sort((a, b) => a - b))
        expect(rows[billed.id]).toMatchObject({ einvoice_id: other.id, einvoice_status: 'draft', charges_closed: true })
        expect(rows[free.id]).toMatchObject({ einvoice_id: null, charges_closed: true })
        await expect(create.locator(`[data-test-subj="einvoice-new-ticket-${billed.id}"]`)).toBeDisabled()
        await expect(create.locator(`[data-test-subj="einvoice-new-ticket-${billed.id}-billed"]`)).toContainText(/Bozza|Draft/)
        await expect(create.locator(`[data-test-subj="einvoice-new-ticket-${free.id}"]`)).toBeEnabled()
        await create.locator(`[data-test-subj="einvoice-new-ticket-${billed.id}-open"]`).click()
        await expect(page).toHaveURL(new RegExp(`tab=all&einvoice=${other.id}$`))
        await expect(create).toHaveCount(0)
        await expect(statusOf(page)).toHaveText(/^(Bozza|Draft)$/)
        await page.locator('[data-test-subj="einvoice-flyout"] [data-test-subj="drawer-close"]').click()
      })

      let draft
      await test.step('The free one is billed: a TD01 of partite dated by the server, the date kept', async () => {
        await page.locator('[data-test-subj="einvoice-new-open"]').click()
        await pickCustomer(page, create, customer.customer_number, { picker: 'einvoice-new-customer' })
        await create.locator(`[data-test-subj="einvoice-new-ticket-${free.id}"]`).check()
        const created = page.waitForResponse(post('/einvoices/'))
        await press(page, create.locator('[data-test-subj="einvoice-new-save"]'))
        const response = await created
        expect(response.status()).toBe(201)
        expect(response.request().postDataJSON()).toEqual({ source: 'partita', document_type: 'TD01', ticket_ids: [free.id] })
        draft = await response.json()
        // the day of the effettuazione: no payment yet, the partita's own day
        expect(draft.issued_on).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        expect(draft.series).toBe('A')
        await expect(flyoutOf(page).locator('[data-test-subj="einvoice-form-date"]')).toHaveValue(draft.issued_on)
        await expect(flyoutOf(page).locator('[data-test-subj="einvoice-save"]')).toBeDisabled()
      })

      await test.step('As a TD24 the server takes the series D and its date: the form follows the answer', async () => {
        const flyout = flyoutOf(page)
        await flyout.locator('[data-test-subj="einvoice-form-type"]').selectOption('TD24')
        await expect(flyout.locator('[data-test-subj="einvoice-form-series"]')).toHaveValue('')
        const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith(`/api/v1/einvoices/${draft.id}/`))
        await press(page, flyout.locator('[data-test-subj="einvoice-save"]'))
        const response = await saved
        expect(response.status()).toBe(200)
        expect(response.request().postDataJSON()).toEqual({ document_type: 'TD24' })
        const body = await response.json()
        expect(body).toMatchObject({ document_type: 'TD24', series: 'D' })
        expect(body.issued_on).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        await expect(flyout.locator('[data-test-subj="einvoice-form-series"]')).toHaveValue('D')
        await expect(flyout.locator('[data-test-subj="einvoice-form-date"]')).toHaveValue(body.issued_on)
        await page.locator('[data-test-subj="einvoice-flyout"] [data-test-subj="drawer-close"]').click()
      })

      await test.step('The search finds the customer\'s drafts by its number', async () => {
        await page.locator('[data-test-subj="einvoice-tab-all"]').click()
        const searched = page.waitForResponse((response) => response.url().includes('/api/v1/einvoices/?') && new URL(response.url()).searchParams.get('q') === customer.customer_number)
        await page.locator('[data-test-subj="einvoice-filter-search"]').fill(customer.customer_number)
        const answer = await searched
        expect(answer.status()).toBe(200)
        expect(new URL(answer.url()).searchParams.get('page')).toBe('1')
        const found = (await answer.json()).results
        expect(found.map((row) => row.id)).toEqual(expect.arrayContaining([other.id, draft.id]))
        expect(found.every((row) => row.customer_number.includes(customer.customer_number))).toBe(true)
        await expect(page.locator(`[data-test-subj="einvoice-row-${other.id}"]`)).toBeVisible()
        await expect(page.locator(`[data-test-subj="einvoice-row-${draft.id}"]`)).toBeVisible()
        await page.locator('[data-test-subj="einvoice-filter-search"]').fill('NESSUNA-FATTURA-ZZZ')
        await expect(page.locator('[data-test-subj="einvoice-table"]')).toContainText(/Nessuna fattura trovata|No invoice found/)
        await page.locator('[data-test-subj="einvoice-filter-search"]').fill(customer.customer_number)
      })

      await test.step('The source filter narrows the list; the invoices on a member\'s behalf are not among the office\'s sources nor series', async () => {
        const byFree = page.waitForResponse((response) => response.url().includes('/api/v1/einvoices/?')
          && new URL(response.url()).searchParams.get('source') === 'free')
        await page.locator('[data-test-subj="einvoice-filter-source"]').selectOption('free')
        expect((await byFree).status()).toBe(200)
        // the list's content through the API: the page may drop a superseded answer's body
        const freeRows = (await (await page.request.get(`/api/v1/einvoices/?source=free&customer_id=${customer.id}`)).json()).results
        expect(freeRows.every((row) => row.source === 'free')).toBe(true)
        // the server shows the invoices on a member's behalf to the administrators only: no option the office would always find empty
        await expect(page.locator('[data-test-subj="einvoice-filter-source"] option[value="free"]')).toHaveCount(1)
        await expect(page.locator('[data-test-subj="einvoice-filter-source"] option[value="member_settlement"]')).toHaveCount(0)
        await expect(page.locator('[data-test-subj="einvoice-filter-series"] option[value="A"]')).toHaveCount(1)
        await expect(page.locator('[data-test-subj="einvoice-filter-series"] option[value="AS"]')).toHaveCount(0)
        expect((await (await page.request.get('/api/v1/einvoices/?source=member_settlement')).json()).results).toEqual([])
        expect((await (await page.request.get('/api/v1/einvoices/?series=AS')).json()).results).toEqual([])
      })
    })
  })

  test("una bozza datata prima dell'ultima fattura della serie non si genera: i controlli lo dicono, datata come l'ultima sì", async ({ page }) => {
    await withAdmin(async (e) => {
      const { later, earlier } = twoDaysOfOneYear(e.today())
      const customer = await e.customer()
      const line = { description: 'Servizio di stoccaggio', unit_price: '10.40', vat_rate: '4.00' }
      // an invoice of the later day in the series A, then a draft of the earlier day after it
      await e.issue(await e.draft({ source: 'free', customer_id: customer.id, lines: [line], issued_on: later }))
      const draft = await e.draft({ source: 'free', customer_id: customer.id, lines: [line], issued_on: earlier })
      expect(draft).toMatchObject({ series: 'A', issued_on: earlier })
      // the checks say it (other specs may number invoices of today meanwhile: the last one of the year is dated the later day)
      const checks = await e.client.getJson(`/einvoices/${draft.id}/checks/`)
      expect(checks.errors).toEqual([expect.objectContaining({ code: 'date_before_previous', field: 'issued_on', previous_date: later })])
      expect(checks.errors[0].previous_number).toMatch(/^A\/\d+$/)
      await loginAs(page, 'office')

      await test.step('The flyout shows the check and keeps the generation disabled', async () => {
        await page.goto(`/einvoices?tab=drafts&einvoice=${draft.id}`)
        const flyout = flyoutOf(page)
        await expect(flyout.locator('[data-test-subj="einvoice-check-date_before_previous"]')).toContainText(/A\/\d+/)
        await expect(flyout.locator('[data-test-subj="einvoice-generate"]')).toBeDisabled()
      })

      await test.step('Dated as the last invoice it follows the series: the checks pass and it is generated', async () => {
        const flyout = flyoutOf(page)
        await flyout.locator('[data-test-subj="einvoice-form-date"]').fill(later)
        const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith(`/api/v1/einvoices/${draft.id}/`))
        await press(page, flyout.locator('[data-test-subj="einvoice-save"]'))
        const response = await saved
        expect(response.status()).toBe(200)
        expect(response.request().postDataJSON()).toEqual({ issued_on: later })
        await expect(flyout.locator('[data-test-subj="einvoice-check-date_before_previous"]')).toHaveCount(0)
        const invoice = await generate(page)
        expect(invoice).toMatchObject({ series: 'A', issued_on: later })
      })
    })
  })

  test("una fattura immediata pagata il giorno prima si data come l'ultima della serie: l'avviso lo dice, il file indica l'effettuazione; un nuovo tipo non cancella la data", async ({ page }) => {
    await withAdmin(async (e) => {
      const today = e.today()
      const { later, earlier } = twoDaysOfOneYear(today)
      const customer = await e.customer()
      const line = { description: 'Servizio di stoccaggio', unit_price: '10.40', vat_rate: '4.00' }
      // a partita picked up and paid in part the earlier day: its effettuazione is that day
      const credits = creditsApi(e.client.request)
      const { ticket } = await credits.pickedUpPartita('WGFE', { customer })
      expect((await e.client.post(`/queue-tickets/${ticket.id}/charges/close/`)).ok()).toBe(true)
      await credits.pay(customer, '1.00', { received_on: earlier, document_pending_reason: 'Fattura elettronica da emettere' })
      // an invoice of the later day in the series A
      await e.issue(await e.draft({ source: 'free', customer_id: customer.id, lines: [line], issued_on: later }))
      await loginAs(page, 'office')
      await page.goto('/einvoices')

      let draft
      await test.step('The draft takes the day of the last invoice of A, and says it is after the effettuazione', async () => {
        await page.locator('[data-test-subj="einvoice-new-open"]').click()
        const create = page.locator('[data-test-subj="einvoice-new"]')
        await pickCustomer(page, create, customer.customer_number, { picker: 'einvoice-new-customer' })
        await create.locator(`[data-test-subj="einvoice-new-ticket-${ticket.id}"]`).check()
        const created = page.waitForResponse(post('/einvoices/'))
        await press(page, create.locator('[data-test-subj="einvoice-new-save"]'))
        const response = await created
        expect(response.status()).toBe(201)
        draft = await response.json()
        expect(draft).toMatchObject({ series: 'A', issued_on: later })
        const warning = { code: 'date_after_effettuazione', severity: 'info', effettuazione: earlier, previous_date: later }
        expect(draft.warnings).toEqual(expect.arrayContaining([expect.objectContaining(warning)]))
        expect(draft.checks.errors).toEqual([])
        const flyout = flyoutOf(page)
        await expect(flyout.locator('[data-test-subj="einvoice-form-date"]')).toHaveValue(later)
        await expect(flyout.locator('[data-test-subj="einvoice-warning-date_after_effettuazione"]')).toContainText(/effettuazione/)
        await expect(flyout.locator('[data-test-subj="einvoice-check-date_after_effettuazione"]')).toContainText(/A\/\d+/)
      })

      await test.step('Generated with that date: the Causale of the file states the effettuazione', async () => {
        const invoice = await generate(page)
        expect(invoice).toMatchObject({ series: 'A', issued_on: later })
        const download = page.waitForEvent('download')
        await press(page, flyoutOf(page).locator('[data-test-subj="einvoice-download-xml"]'))
        const xml = fs.readFileSync(await (await download).path(), 'utf8')
        const [year, month, day] = earlier.split('-')
        expect(xml).toContain(`<Data>${later}</Data>`)
        expect(xml).toContain(`<Causale>Data di effettuazione dell'operazione: ${day}/${month}/${year}</Causale>`)
        await page.locator('[data-test-subj="einvoice-flyout"] [data-test-subj="drawer-close"]').click()
      })

      await test.step('A free deferred draft made immediate keeps its date (a free TD01 has no default of its own)', async () => {
        const deferred = await e.draft({ source: 'free', customer_id: customer.id, lines: [line], document_type: 'TD24' })
        expect(deferred).toMatchObject({ series: 'D', issued_on: today })
        await page.goto(`/einvoices?tab=drafts&einvoice=${deferred.id}`)
        const flyout = flyoutOf(page)
        await flyout.locator('[data-test-subj="einvoice-form-type"]').selectOption('TD01')
        await expect(flyout.locator('[data-test-subj="einvoice-form-date"]')).toHaveValue(today)
        const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith(`/api/v1/einvoices/${deferred.id}/`))
        await press(page, flyout.locator('[data-test-subj="einvoice-save"]'))
        const response = await saved
        expect(response.status()).toBe(200)
        expect(response.request().postDataJSON()).toEqual({ document_type: 'TD01' })
        expect(await response.json()).toMatchObject({ document_type: 'TD01', series: 'A', issued_on: today })
        await expect(flyout.locator('[data-test-subj="einvoice-form-series"]')).toHaveValue('A')
        await expect(flyout.locator('[data-test-subj="einvoice-form-date"]')).toHaveValue(today)
      })
    })
  })

  test("le ricevute firmate .p7m si importano, quelle senza impronta (Hash) si rifiutano; la fattura si trova per numero", async ({ page }) => {
    await withAdmin(async (e) => {
      const customer = await e.customer()
      const line = { description: 'Servizio di stoccaggio', unit_price: '10.40', vat_rate: '4.00' }
      const signed = await e.issue(await e.draft({ source: 'free', customer_id: customer.id, lines: [line] }))
      const unsigned = await e.issue(await e.draft({ source: 'free', customer_id: customer.id, lines: [line] }))
      await loginAs(page, 'office')
      await page.goto('/einvoices?tab=issued')

      await test.step('The search finds the invoice by its number as printed', async () => {
        const searched = page.waitForResponse((response) => response.url().includes('/api/v1/einvoices/?') && new URL(response.url()).searchParams.get('q') === signed.number_text)
        await page.locator('[data-test-subj="einvoice-filter-search"]').fill(signed.number_text)
        const found = (await (await searched).json()).results
        expect(found.map((row) => row.id)).toContain(signed.id)
        expect(found.every((row) => row.number_text.includes(signed.number_text) || row.customer_number.includes(signed.number_text))).toBe(true)
        await expect(page.locator(`[data-test-subj="einvoice-row-${signed.id}"]`)).toContainText(signed.number_text)
      })

      await test.step('A receipt in a signed envelope is read from its content; one without the Hash is refused', async () => {
        await page.locator('[data-test-subj="einvoice-receipts-open"]').click()
        const modal = page.locator('[data-test-subj="einvoice-receipts-modal"]')
        await expect(modal.locator('[data-test-subj="einvoice-receipts-file"]')).toHaveAttribute('accept', /\.p7m/)
        const base = (invoice) => invoice.file_name.replace(/\.xml$/, '')
        await modal.locator('[data-test-subj="einvoice-receipts-file"]').setInputFiles([
          {
            name: `${base(signed)}_RC_001.xml.p7m`, mimeType: 'application/pkcs7-mime',
            buffer: e.signedEnvelope(e.receiptXml('RC', signed.file_name, { hash: e.currentHash(signed) })),
          },
          // no <Hash>: it could move an invoice it does not belong to (400 receipt_hash_missing)
          { name: `${base(unsigned)}_MC_001.xml`, mimeType: 'application/xml', buffer: e.receiptXml('MC', unsigned.file_name) },
        ])
        const imported = page.waitForResponse(post('/einvoices/receipts/'))
        await press(page, modal.locator('[data-test-subj="einvoice-receipts-send"]'))
        const response = await imported
        expect(response.status()).toBe(201)
        const results = (await response.json()).results
        expect(results.map((result) => result.ok)).toEqual([true, false])
        expect(results[1].error).toMatchObject({ code: 'receipt_hash_missing', einvoice_id: unsigned.id, kind: 'MC' })
        const ok = modal.locator('[data-test-subj="einvoice-receipt-result-0"]')
        await expect(ok).toHaveAttribute('data-ok', 'true')
        await expect(ok).toContainText(`${base(signed)}_RC_001.xml.p7m`)
        await expect(ok).toContainText(/Consegnata|Delivered/)
        const refused = modal.locator('[data-test-subj="einvoice-receipt-result-1"]')
        await expect(refused).toHaveAttribute('data-ok', 'false')
        await expect(refused).toContainText(/Hash/)
        await expect(refused).toContainText(/Mancata consegna|Failed delivery/)
        await modal.locator('[data-test-subj="einvoice-receipts-close"]').click()
        expect((await e.einvoice(signed.id)).status).toBe('delivered')
        expect((await e.einvoice(unsigned.id)).status).toBe('sent')
      })
    })
  })

  test("l'amministratore imposta i dati fiscali del frantoio e le regole, e registra un documento RT il cui POS non torna", async ({ page }) => {
    await withAdmin(async (e) => {
      await loginAs(page, 'admin')

      await test.step('The mill\'s FatturaPA data in the settings: only the changed field is saved', async () => {
        await page.goto('/settings')
        const panel = page.locator('[data-test-subj="settings-einvoice"]')
        await expect(panel.locator('[data-test-subj="settings-einvoice-seat_city"]')).toHaveValue('Corato')
        await expect(panel.locator('[data-test-subj="settings-einvoice-fiscal_regime_code"]')).toHaveValue('RF01')
        await expect(panel.locator('[data-test-subj="settings-einvoice-missing"]')).toHaveCount(0)
        await panel.locator('[data-test-subj="settings-einvoice-seat_postal_code"]').fill('7003')
        await expect(panel.locator('[data-test-subj="settings-einvoice-save"]')).toBeDisabled()
        await panel.locator('[data-test-subj="settings-einvoice-seat_street_number"]').fill('12')
        await panel.locator('[data-test-subj="settings-einvoice-seat_postal_code"]').fill('70033')
        const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith('/api/v1/app-settings/'))
        await press(page, panel.locator('[data-test-subj="settings-einvoice-save"]'))
        const response = await saved
        expect(response.status()).toBe(200)
        expect(response.request().postDataJSON()).toEqual({ seat_street_number: '12' })
        // a toast, outside the panel
        await expect(page.locator('[data-test-subj="settings-einvoice-saved"]')).toBeVisible()
      })

      await test.step('The e-invoicing policy refuses an adapter that does not exist', async () => {
        await page.goto('/admin_policies')
        await page.locator('[data-test-subj="admin-policies-tab-einvoicing"]').click()
        const panel = page.locator('[data-test-subj="admin-policies-panel-einvoicing"]')
        const adapter = panel.locator('[data-test-subj="policy-einvoicing-adapter"]')
        await expect(adapter).toHaveValue('manual_xml_v1')
        await expect(panel.locator('[data-test-subj="policy-einvoicing-retention"]')).toHaveValue('10')
        // the adapters that exist, read-only (wave G), never sent back
        await expect(panel.locator('[data-test-subj="policy-einvoicing-adapters"]')).toContainText('manual_xml_v1')
        await expect(panel.locator('[data-test-subj="policy-einvoicing-rt-adapters"]')).toContainText('manual')
        await adapter.fill('intermediario_x')
        const refused = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith('/api/v1/admin-policy/einvoicing/'))
        await press(page, panel.locator('[data-test-subj="policy-einvoicing-save"]'))
        const refusal = await refused
        expect(refusal.status()).toBe(400)
        expect(refusal.request().postDataJSON()).toEqual({ einvoice_adapter: 'intermediario_x' })
        await expect(panel.locator('[data-test-subj="policy-einvoicing-save-error"]')).toBeVisible()
        await expect(panel).toContainText('manual_xml_v1')
        await adapter.fill('manual_xml_v1')
        await expect(panel.locator('[data-test-subj="policy-einvoicing-save"]')).toBeDisabled()
        expect((await e.client.getJson('/admin-policy/einvoicing/')).einvoice_adapter).toBe('manual_xml_v1')
      })

      await test.step('An RT sale of 30 in cash and 20 by card, with a POS payment of 15: RT_POS_MISMATCH', async () => {
        const customer = await e.customer()
        const payment = await creditsApi(e.client.request).pay(customer, '15.00', { method: 'pos', document_pending_reason: 'E2E: scontrino da registrare' })
        const number = `${String(Date.now() % 10000).padStart(4, '0')}-${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`
        await page.goto('/einvoices')
        await page.locator('[data-test-subj="einvoice-rt-open"]').click()
        const rt = page.locator('[data-test-subj="einvoice-rt"]')
        await rt.locator('[data-test-subj="einvoice-rt-serial"]').fill('e2ert01')
        await rt.locator('[data-test-subj="einvoice-rt-number"]').fill(number)
        await rt.locator('[data-test-subj="einvoice-rt-cash"]').fill('30')
        await rt.locator('[data-test-subj="einvoice-rt-electronic"]').fill('20,00')
        await expect(rt.locator('[data-test-subj="einvoice-rt-total"]')).toContainText(/50[.,]00/)
        await pickCustomer(page, rt, customer.customer_number, { picker: 'einvoice-rt-customer' })
        await rt.locator(`[data-test-subj="einvoice-rt-payment-${payment.id}"]`).check()
        const recorded = page.waitForResponse(post('/rt-documents/'))
        await press(page, rt.locator('[data-test-subj="einvoice-rt-save"]'))
        const response = await recorded
        expect(response.status()).toBe(201)
        expect(response.request().postDataJSON()).toMatchObject({
          rt_document_kind: 'sale', rt_serial: 'E2ERT01', number, amount_cash: '30', amount_electronic: '20.00', customer_id: customer.id, payment_ids: [payment.id],
        })
        const document = await response.json()
        expect(document).toMatchObject({ kind: 'commercial', amount: '50.00', amount_electronic: '20.00' })
        await expect(rt).toHaveCount(0)

        await page.goto('/reconciliation?tab=items')
        await page.locator('[data-test-subj="recon-filter-code"]').selectOption('RT_POS_MISMATCH')
        const item = page.locator('[data-test-subj^="recon-item-row-"]', { hasText: number })
        await expect(item).toContainText(/(elettronico|electronic) (€\s?)?20[.,]00/)
        await expect(item).toContainText(/POS (€\s?)?15[.,]00/)
        await item.locator('[data-test-subj="recon-action-open_document"]').click()
        await expect(page.locator('[data-test-subj="recon-document-flyout"]')).toContainText(/15[.,]00/)
      })
    })
  })

  test("l'amministratore spegne e riaccende la serie dei soci (AS), ogni volta con un motivo, e il registro attività lo dice", async ({ page }) => {
    const admin = await apiAs('admin')
    const seriesOf = async () => (await (await admin.get('/api/v1/einvoices/series/')).json()).find((row) => row.code === 'AS')
    const before = await seriesOf()
    expect(before, "the members' series of migration 0122").toBeTruthy()
    const reason = `Collaudo E2E della serie dei soci ${Date.now()}`
    try {
      await loginAs(page, 'admin')
      await page.goto('/settings')
      const section = page.locator('[data-test-subj="settings-einvoice-member-series"]')
      const box = section.locator('[data-test-subj="settings-einvoice-member-series-active"]')
      await expect(box).toBeChecked({ checked: before.is_active })
      for (const on of [!before.is_active, before.is_active]) {
        await test.step(on ? 'Switched on, with its reason' : 'Switched off, with its reason', async () => {
          await dismissToasts(page)
          await box.click()
          const modal = page.locator('[data-test-subj="settings-einvoice-member-series-change-modal"]')
          await expect(modal).toContainText(on ? /Attivare|Switch on/ : /Disattivare|Switch off/)
          // nothing changes before the reason
          await expect(box).toBeChecked({ checked: !on })
          await modal.locator('[data-test-subj="settings-einvoice-member-series-change-reason"]').fill(reason)
          const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith('/api/v1/einvoices/series/AS/'))
          await modal.locator('[data-test-subj="settings-einvoice-member-series-change-confirm"]').click()
          const response = await saved
          expect(response.status()).toBe(200)
          expect(response.request().postDataJSON()).toEqual({ is_active: on, reason })
          expect(await response.json()).toMatchObject({ code: 'AS', is_active: on, member_settlement: true })
          await expect(modal).toHaveCount(0)
          await expect(box).toBeChecked({ checked: on })
          expect((await seriesOf()).is_active).toBe(on)
        })
      }

      await test.step('The activity log names the change, with its reason, under its own type', async () => {
        const events = await (await admin.get('/api/v1/audit-events/?event_type=cooperative.member_series_changed&limit=2')).json()
        expect(events.map((event) => [event.payload.is_active, event.payload.reason])).toEqual([[before.is_active, reason], [!before.is_active, reason]])
        await page.goto('/audit?audit.f.event_type=cooperative.member_series_changed')
        const row = page.locator(`[data-test-subj="audit-row-${events[0].id}"]`)
        await expect(row).toContainText(before.is_active ? /Serie dei soci AS attivata|Members' series AS switched on/ : /Serie dei soci AS disattivata|Members' series AS switched off/)
        await expect(row.locator('[data-test-subj="audit-event-reason"]')).toContainText(reason)
      })
    } finally {
      const now = await seriesOf()
      if (now && now.is_active !== before.is_active) {
        await admin.patch('/api/v1/einvoices/series/AS/', { is_active: before.is_active, reason: 'Ripristino dopo il collaudo E2E' })
      }
      await admin.dispose()
    }
  })
})
