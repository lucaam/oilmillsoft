const { test, expect } = require('@playwright/test')
const { apiAs, loginAs, logout, postAsCurrentUser, withSetting } = require('./authHelper')
const { bottlingApi } = require('./helpers/bottling')

// The finished product and its labels (docs/specs/parere-ondata-h.md §4): the office creates an
// article; the label of a classified lot of the mill shows its statements (the category and origin
// texts, the harvest campaign before the TMC, the lot) and the unverified texts their warning; a
// lot of the mill produces its stock and a movement out lowers it; a gift and a breakage follow the
// policy stock_adjustment_roles. The data come through the API: the mill's own oil (an opening
// balance of the mill, policy stock_adjustment_roles: an administrator's session), the texts (none is
// seeded: entered unverified), a template; the mill's legal data (the food business operator) and the
// policy stock_adjustment_roles are set for a test and restored after it.

test.describe.configure({ timeout: 120_000 })

const unique = () => `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 10)}`
// a day in the mill's time zone, `days` from today (the TMC of a lot follows its bottling)
const millDayAfter = (days) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + days * 86_400_000))

async function ok(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

// An administrator's API session for the data of a test, disposed after it.
async function withAdmin(fn) {
  const admin = await apiAs('admin')
  try {
    return await fn(bottlingApi(admin.request))
  } finally {
    await admin.dispose()
  }
}

// The policy stock_adjustment_roles (a gift or a breakage of the mill's packages, a reversal) set to
// `roles` for the time of `fn`, then the previous value back.
async function withAdjusters(roles, fn) {
  const admin = await apiAs('admin')
  try {
    return await withSetting(admin.request, { stock_adjustment_roles: roles }, fn, '/api/v1/admin-policy/stock/')
  } finally {
    await admin.dispose()
  }
}

// A tank with `kg` of the mill's own oil (an opening balance of the mill, category evo).
async function millOil(b, kg = '500.00') {
  const tank = await b.createTank()
  await ok(await b.client.post('/stock/opening-balances/', {
    tank_id: tank.id, customer_id: null, kg, category: 'evo', reason: 'Giacenza di avvio del frantoio per il collaudo',
  }), 'opening balance of the mill')
  return tank
}

// The active text of a category or of an origin, unverified: created, or changed (a change of
// the text takes the verification away) when one is there already.
async function unverifiedText(b, kind, code, text) {
  const path = kind === 'category' ? '/labels/category-texts/' : '/labels/origin-texts/'
  const key = kind === 'category' ? 'category' : 'origin_code'
  const current = (await b.client.getJson(path)).find((row) => row[key] === code && row.is_active)
  if (current) return ok(await b.client.patch(`${path}${current.id}/`, { text: `${text} (${unique()})`, verified: false }), `${kind} text`)
  return ok(await b.client.post(path, { [key]: code, text, source: 'Inserito per il collaudo' }), `${kind} text`)
}

test('WH-E-1: the office creates an article of 0.75 L bottles', async ({ page }) => {
  const code = `E2E${unique()}`
  await loginAs(page, 'office')
  await page.goto('/products')
  await expect(page.locator('[data-test-subj="products-tab-articles"]')).toHaveAttribute('aria-selected', 'true')
  await page.locator('[data-test-subj="article-new"]').click()
  const flyout = page.locator('[data-test-subj="article-flyout"]')
  await expect(flyout).toBeVisible()
  await flyout.locator('[data-test-subj="article-code"]').fill(code)
  await flyout.locator('[data-test-subj="article-name"]').fill('Olio del collaudo 0,75 L')
  const format = await flyout.locator('[data-test-subj="article-format"] option', { hasText: 'BOT075' }).getAttribute('value')
  await flyout.locator('[data-test-subj="article-format"]').selectOption(format)
  await flyout.locator('[data-test-subj="article-storage_text"]').fill('Conservare al riparo dalla luce e dal calore')
  const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/labels/articles/'))
  await flyout.locator('[data-test-subj="article-save"]').click()
  const answer = await sent
  expect(answer.status()).toBe(201)
  const article = await answer.json()
  expect([article.code, article.format.code, article.category]).toEqual([code, 'BOT075', 'evo'])
  await expect(flyout).toHaveCount(0)
  const row = page.locator(`[data-test-subj="article-row-${code}"]`)
  await expect(row).toBeVisible()
  // no nutrition declaration yet: the label will warn, never block
  await expect(row.locator(`[data-test-subj="article-warnings-${code}"]`)).toContainText(/Dichiarazione nutrizionale assente|No nutrition declaration/)
})

test('WH-E-2: the label of a classified lot shows its statements, and the unverified texts their warning', async ({ page }) => {
  await withAdmin((b) => b.withMillData(async () => {
    const tank = await millOil(b)
    const category = await unverifiedText(b, 'category', 'evo', 'Olio extra vergine di oliva - categoria superiore ottenuto direttamente dalle olive')
    const origin = await unverifiedText(b, 'origin', '1', 'Prodotto in Italia da olive raccolte in Italia')
    const format = await b.format('BOT075')
    const template = await ok(await b.client.post('/labels/templates/', { code: `T${unique()}`, name: 'Etichetta del collaudo', width_mm: '70', height_mm: '50' }),
      'template')
    // A-3: the storage conditions are mandatory on the label
    const article = await ok(await b.client.post('/labels/articles/', { code: `L${unique()}`, name: 'Olio del collaudo', category: 'evo', format_id: format.id,
      template_id: template.id, storage_text: 'Conservare al riparo dalla luce e dal calore' }), 'article')
    const proposal = await b.client.getJson(`/labels/tmc-proposal/?performed_on=${new Date().toISOString().slice(0, 10)}`)
    const { lot_code: lot, run } = await ok(await b.client.post('/finished-goods/lots/', {
      tank_id: tank.id, bulk_kg: '13.74', category: 'evo', best_before: proposal.best_before, harvest_campaign: '2026/2027',
      lines: [{ format_id: format.id, units: 20 }],
    }), 'lot of the mill')

    await loginAs(page, 'office')
    await page.goto('/products?tab=texts')
    await expect(page.locator('[data-test-subj="label-text-verified-category-evo"]')).toHaveText(/Da verificare|To be verified/)
    await expect(page.locator('[data-test-subj="label-text-verified-origin-1"]')).toHaveText(/Da verificare|To be verified/)

    await page.locator('[data-test-subj="products-tab-prints"]').click()
    await page.locator('[data-test-subj="label-print-new"]').click()
    const flyout = page.locator('[data-test-subj="label-print-flyout"]')
    await expect(flyout).toBeVisible()
    await expect(flyout.locator(`[data-test-subj="label-print-lot"] option[value="${run.id}"]`)).toBeAttached()
    await flyout.locator('[data-test-subj="label-print-lot"]').selectOption(String(run.id))
    await flyout.locator('[data-test-subj="label-print-article"]').selectOption(String(article.id))
    await flyout.locator('[data-test-subj="label-print-template"]').selectOption(String(template.id))
    await flyout.locator('[data-test-subj="label-print-preview"]').click()
    await expect(flyout.locator('[data-test-subj="label-preview"]')).toBeVisible()
    await expect(flyout.locator('[data-test-subj="label-preview-front"] [data-test-subj="label-preview-denomination"]')).toContainText(category.text)
    await expect(flyout.locator('[data-test-subj="label-preview-front"] [data-test-subj="label-preview-origin"]')).toContainText(origin.text)
    const tmc = proposal.best_before.split('-').reverse().join('/')
    const back = flyout.locator('[data-test-subj="label-preview-back"]')
    await expect(back.locator('[data-test-subj="label-preview-best_before"]')).toHaveText(
      new RegExp(`Campagna di raccolta 2026/2027\\s*Da consumarsi preferibilmente entro il ${tmc}`))
    await expect(back.locator('[data-test-subj="label-preview-lot"]')).toHaveText(lot)
    await expect(flyout.locator('[data-test-subj="label-print-warnings-label_text_unverified"]')).toBeVisible()

    // the print freezes the label and opens its PDF
    const created = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/labels/prints/'))
    const pdf = page.waitForResponse((response) => /\/api\/v1\/labels\/prints\/\d+\/pdf\/$/.test(response.url()))
    const popup = page.waitForEvent('popup', { timeout: 10_000 }).catch(() => null)
    await flyout.locator('[data-test-subj="label-print-save"]').click()
    const answer = await created
    expect(answer.status()).toBe(201)
    const { print, warnings } = await answer.json()
    expect(warnings.map((warning) => warning.code)).toContain('label_text_unverified')
    const document = await pdf
    expect(document.status()).toBe(200)
    expect(document.headers()['content-type']).toBe('application/pdf')
    await (await popup)?.close()
    await expect(page.locator(`[data-test-subj="label-print-row-${print.id}"]`)).toContainText(lot)

    // printed: the lot's TMC no longer changes (best_before_editable false): read only, saying why
    await page.locator('[data-test-subj="label-print-new"]').click()
    const again = page.locator('[data-test-subj="label-print-flyout"]')
    await expect(again.locator(`[data-test-subj="label-print-lot"] option[value="${run.id}"]`)).toBeAttached()
    await again.locator('[data-test-subj="label-print-lot"]').selectOption(String(run.id))
    const tmcField = again.locator('[data-test-subj="label-lot-tmc"] [data-test-subj="label-lot-best_before"]')
    await expect(tmcField).toHaveValue(proposal.best_before)
    await expect(tmcField).toHaveAttribute('readonly', '')
    await expect(again.locator('[data-test-subj="label-lot-tmc"]')).toContainText(/non cambia più|no longer changes/)
    await expect(again.locator('[data-test-subj="label-lot-tmc-save"]')).toBeDisabled()
    // the server refuses it all the same
    const refusal = await b.client.patch(`/labels/lots/${run.id}/label-data/`, { best_before: millDayAfter(700) })
    expect(refusal.status(), await refusal.text()).toBe(409)
    expect((await refusal.json()).code).toBe('lot_has_prints')
  }))
})

test('WH-E-3: a lot of the mill produces its stock, and a movement out lowers it', async ({ page }) => {
  // the office's gift: the policy names the staff (the administrators by default)
  await withAdjusters('staff', () => withAdmin(async (b) => {
    const tank = await millOil(b, '200.00')
    await loginAs(page, 'office')
    await page.goto('/products?tab=stock')
    await page.locator('[data-test-subj="fg-lot-new"]').click()
    const flyout = page.locator('[data-test-subj="mill-lot-flyout"]')
    await expect(flyout).toBeVisible()
    await expect(flyout.locator(`[data-test-subj="mill-lot-tank"] option[value="${tank.id}"]`)).toBeAttached()
    await flyout.locator('[data-test-subj="mill-lot-tank"]').selectOption(String(tank.id))
    await flyout.locator('[data-test-subj="mill-lot-kg"]').fill('82.44')
    await flyout.locator('[data-test-subj="mill-lot-units-BOT075"]').fill('120')
    await expect(flyout.locator('[data-test-subj="mill-lot-liters"]')).toContainText(/90[.,]00 L/)
    await expect(flyout.locator('[data-test-subj="mill-lot-best-before"]')).not.toHaveValue('')  // the TMC proposed by the rules
    // a tank without a DOP/IGP certification: its lot never gets a DOP/IGP origin (12, 13, 14)
    const origin = flyout.locator('[data-test-subj="mill-lot-origin"]')
    await expect(origin.locator('option[value="1"]')).toBeAttached()
    await expect(origin.locator('option[value="13"]')).toHaveCount(0)
    const chosen = (await origin.inputValue()) === '3' ? '4' : '3'
    await origin.selectOption(chosen)
    const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/finished-goods/lots/'))
    await flyout.locator('[data-test-subj="mill-lot-save"]').click()
    const answer = await sent
    expect(answer.status(), await answer.text()).toBe(201)
    expect(answer.request().postDataJSON()).toMatchObject({ origin_code: chosen })
    const { lot_code: lot, run } = await answer.json()
    expect([run.mill_lot, run.customer, run.operation, run.liters_obtained]).toEqual([true, null, 'L', '90.00'])
    await expect(flyout).toHaveCount(0)
    const stock = page.locator(`[data-test-subj="fg-lot-stock-${lot}-BOT075"]`)
    await expect(stock).toContainText(/120 (di|of) 120/)

    // a gift of 10 bottles: the stock goes down to 110
    await page.locator(`[data-test-subj="fg-lot-row-${lot}"] [data-test-subj="fg-lot-move"]`).click()
    const move = page.locator('[data-test-subj="fg-movement-flyout"]')
    await expect(move).toBeVisible()
    await move.locator('[data-test-subj="fg-movement-kind"]').selectOption('gift')
    await move.locator('[data-test-subj="fg-movement-units"]').fill('10')
    const recorded = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/finished-goods/movements/'))
    await move.locator('[data-test-subj="fg-movement-save"]').click()
    expect((await recorded).status()).toBe(201)
    await expect(move).toHaveCount(0)
    await expect(stock).toContainText(/110 (di|of) 120/)
    expect((await b.client.getJson(`/finished-goods/stock/?format_id=${run.lines[0].format.id}`)).results
      .find((row) => row.lot_code === lot).available_units).toBe(110)

    // the movements of the lot: its production and the gift
    await page.locator(`[data-test-subj="fg-lot-row-${lot}"] [data-test-subj="fg-lot-history"]`).click()
    const history = page.locator(`[data-test-subj="fg-movements-${lot}"]`)
    await expect(history).toContainText(/Omaggio|Gift/)
    await expect(history).toContainText(/Produzione|Production/)
  }))
})

test('a lot awaiting classification is only emptied, broken or taken back; a classified one has every movement', async ({ page }) => {
  // guida SIAN v6 §7.7 p. 56: the oil "in attesa" is not on sale nor where it is sold (the company shop, S9)
  const lots = await withAdmin(async (b) => {
    const format = await b.format('BOT075')
    const unclassifiedTank = await b.createTank()
    await ok(await b.client.post('/stock/opening-balances/', {
      tank_id: unclassifiedTank.id, customer_id: null, kg: '200.00', category: 'pending', reason: 'Giacenza di avvio del frantoio per il collaudo',
    }), 'opening balance of the mill in attesa')
    const pending = await ok(await b.client.post('/finished-goods/lots/', { tank_id: unclassifiedTank.id, bulk_kg: '13.74', category: 'pending',
      acknowledge: ['tl_unclassified'], lines: [{ format_id: format.id, units: 20 }] }), 'lot in attesa')
    const classified = await ok(await b.client.post('/finished-goods/lots/', { tank_id: (await millOil(b, '200.00')).id, bulk_kg: '13.74',
      category: 'evo', lines: [{ format_id: format.id, units: 20 }] }), 'lot of extra vergine')
    return { pending: pending.lot_code, classified: classified.lot_code, format: format.id, run: classified.run.id }
  })
  const offered = async (lot) => {
    await page.locator(`[data-test-subj="fg-lot-row-${lot}"] [data-test-subj="fg-lot-move"]`).click()
    const move = page.locator('[data-test-subj="fg-movement-flyout"]')
    await expect(move).toBeVisible()
    const kinds = await move.locator('[data-test-subj="fg-movement-kind"] option').evaluateAll((options) => options.map((option) => option.getAttribute('data-test-subj')))
    await move.locator('[data-test-subj="fg-movement-cancel"]').click()
    await expect(move).toHaveCount(0)
    return kinds
  }
  await withAdjusters('admins', async () => {
    // a gift or a breakage follows stock_adjustment_roles: not the office's, and the server refuses it
    await loginAs(page, 'office')
    await page.goto('/products?tab=stock')
    await expect(page.locator(`[data-test-subj="fg-lot-row-${lots.pending}"] [data-test-subj="fg-lot-unclassified"]`)).toBeVisible()
    expect(await offered(lots.pending)).toEqual(['fg-movement-kind-emptying', 'fg-movement-kind-return'])
    expect(await offered(lots.classified)).toEqual(['fg-movement-kind-shop_transfer', 'fg-movement-kind-emptying', 'fg-movement-kind-return',
      'fg-movement-kind-sale'])
    for (const kind of ['gift', 'breakage']) {
      const refused = await postAsCurrentUser(page, '/api/v1/finished-goods/movements/', { run_id: lots.run, format_id: lots.format, kind, units: 1,
        reason: 'Bottiglia caduta dal bancale' })
      expect(refused.status, JSON.stringify(refused.data)).toBe(403)
    }

    await logout(page)
    await loginAs(page, 'admin')
    await page.goto('/products?tab=stock')
    await expect(page.locator(`[data-test-subj="fg-lot-row-${lots.pending}"] [data-test-subj="fg-lot-unclassified"]`)).toBeVisible()
    expect(await offered(lots.pending)).toEqual(['fg-movement-kind-emptying', 'fg-movement-kind-breakage', 'fg-movement-kind-return'])
    expect(await offered(lots.classified)).toEqual(['fg-movement-kind-gift', 'fg-movement-kind-shop_transfer', 'fg-movement-kind-emptying',
      'fg-movement-kind-breakage', 'fg-movement-kind-return', 'fg-movement-kind-sale'])
  })
})

// A lot of the mill of 20 bottles, bottled "in attesa" and then lampante with the classification of its tank.
async function lampanteLot(b) {
  const format = await b.format('BOT075')
  const source = await b.createTank()
  await ok(await b.client.post('/stock/opening-balances/', {
    tank_id: source.id, customer_id: null, kg: '200.00', category: 'pending', reason: 'Giacenza di avvio del frantoio per il collaudo',
  }), 'opening balance of the mill in attesa')
  const lot = await ok(await b.client.post('/finished-goods/lots/', { tank_id: source.id, bulk_kg: '13.74', category: 'pending',
    acknowledge: ['tl_unclassified'], lines: [{ format_id: format.id, units: 20 }] }), 'lot in attesa')
  const classification = { tank_id: source.id, category_to: 'lampante', reason: 'Classificazione del collaudo: olio lampante' }
  let classified = await b.client.post('/sian/classifications/', classification)
  if (classified.status() === 409) {  // without an analysis the lampante asks its confirmation, with a reason
    const asked = (await classified.json()).warnings.map((warning) => warning.code)
    classified = await b.client.post('/sian/classifications/', { ...classification, acknowledge: asked,
      override_reason: 'Analisi non ancora arrivata dal laboratorio' })
  }
  await ok(classified, 'classification lampante')
  return lot.lot_code
}

// docs/specs/confezionato-lampante-e-attesa.md CA-1.8: the lampante emptied into extra vergine asks a confirmation
test('a lampante lot emptied into extra vergine asks a confirmation and then the O1 of the tank; into an empty tank nothing', async ({ page }) => {
  const { lot, evo, empty } = await withAdmin(async (b) => ({ lot: await lampanteLot(b), evo: await millOil(b, '300.00'), empty: await b.createTank() }))
  await loginAs(page, 'office')
  await page.goto('/products?tab=stock')
  const move = page.locator('[data-test-subj="fg-movement-flyout"]')
  const emptyTwoBottles = async (tank) => {
    await page.locator(`[data-test-subj="fg-lot-row-${lot}"] [data-test-subj="fg-lot-move"]`).click()
    await expect(move).toBeVisible()
    await move.locator('[data-test-subj="fg-movement-kind"]').selectOption('emptying')
    await move.locator('[data-test-subj="fg-movement-units"]').fill('2')
    await move.locator('[data-test-subj="fg-movement-tank"]').selectOption(String(tank.id))
    await move.locator('[data-test-subj="fg-movement-reason"]').fill('Svuotamento del lotto lampante per il collaudo')
    const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/finished-goods/movements/'))
    await move.locator('[data-test-subj="fg-movement-save"]').click()
    return sent
  }

  await test.step('Into extra vergine: the confirmation, then the warning of the O1', async () => {
    const asked = await emptyTwoBottles(evo)
    expect(asked.status()).toBe(409)
    expect(await asked.json()).toMatchObject({ code: 'confirmation_required',
      warnings: [{ code: 'emptying_category_mismatch', tank_id: evo.id, tank_categories: ['evo'] }] })
    await expect(move.locator('[data-test-subj="fg-movement-mix-emptying_category_mismatch"]')).toHaveText(
      /La botte contiene olio di un'altra categoria: conferma lo svuotamento del lampante\.|The tank holds oil of another category: confirm the emptying of the lampante oil\./)
    // with the question asked, the footer's only button is the confirmation: nothing sends it unconfirmed
    await expect(move.locator('[data-test-subj="fg-movement-confirm-mix"]')).toHaveText(/^(Conferma lo svuotamento|Confirm the emptying)$/)
    await expect(move.locator('[data-test-subj="fg-movement-save"]')).toHaveCount(0)
    const confirmed = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/v1/finished-goods/movements/'))
    await move.locator('[data-test-subj="fg-movement-confirm-mix"]').click()
    const answer = await confirmed
    expect(answer.status(), await answer.text()).toBe(201)
    expect(answer.request().postDataJSON()).toMatchObject({ kind: 'emptying', tank_id: evo.id, acknowledge: ['emptying_category_mismatch'] })
    expect((await answer.json()).warnings).toEqual([{ code: 'tank_reclassification_needed', severity: 'warning', tank_id: evo.id }])
    await expect(move).toHaveCount(0)
    await expect(page.locator('[data-test-subj="toast"]').filter({
      hasText: /omogeneizzala con un'operazione O1|homogenise it with an O1 operation/ })).toBeVisible()
  })

  await test.step('Into an empty tank: no confirmation', async () => {
    const answer = await emptyTwoBottles(empty)
    expect(answer.status(), await answer.text()).toBe(201)
    expect(answer.request().postDataJSON()).not.toHaveProperty('acknowledge')
    expect((await answer.json()).warnings).toEqual([])
    await expect(move).toHaveCount(0)
    await expect(page.locator(`[data-test-subj="fg-lot-stock-${lot}-BOT075"]`)).toContainText(/16 (di|of) 20/)
  })
})

// a 1×1 PNG: the EU organic logo of the test (the archive checks the bytes are a PNG)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

test('WH-E-4: the office uploads the EU organic logo of an article from its form', async ({ page }) => {
  // A-4 (Reg. UE 2018/848 art. 32): a label with the organic statement prints the logo
  const article = await withAdmin(async (b) => {
    const format = await b.format('BOT075')
    return ok(await b.client.post('/labels/articles/', { code: `B${unique()}`, name: 'Olio biologico del collaudo', category: 'evo',
      format_id: format.id, storage_text: 'Conservare al riparo dalla luce', claim_organic: true, organic_control_code: 'IT-BIO-009' }), 'article')
  })
  expect(article.warnings.map((warning) => warning.code)).toContain('organic_logo_missing')
  await loginAs(page, 'office')
  await page.goto('/products')
  const row = page.locator(`[data-test-subj="article-row-${article.code}"]`)
  await expect(row).toBeVisible()
  await row.locator('[data-test-subj="article-edit"]').click()
  const flyout = page.locator('[data-test-subj="article-flyout"]')
  await expect(flyout.locator('[data-test-subj="article-organic_logo-current"]')).toContainText(/Nessun logo caricato|No logo uploaded/)
  await flyout.locator('[data-test-subj="article-organic_logo"]').setInputFiles({ name: 'logo-bio.png', mimeType: 'image/png', buffer: PNG })
  const sent = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(`/api/v1/labels/articles/${article.id}/organic-logo/`))
  await flyout.locator('[data-test-subj="article-organic_logo-upload"]').click()
  const answer = await sent
  expect(answer.status(), await answer.text()).toBe(201)
  expect((await answer.json()).organic_logo).toMatchObject({ content_type: 'image/png' })
  await expect(flyout.locator('[data-test-subj="article-organic_logo-current"]')).toContainText(/Logo caricato|Logo uploaded/)
})

test('WH-E-5: the print of an article that declares the acidity edits the maximum values at the TMC of the lot', async ({ page }) => {
  // A-5 (Reg. UE 2022/2104 art. 10 lett. d): the lot's data, never below its analysis
  const { run, article } = await withAdmin(async (b) => {
    const tank = await millOil(b, '200.00')
    const format = await b.format('BOT075')
    const created = await ok(await b.client.post('/labels/articles/', { code: `A${unique()}`, name: 'Olio con acidità', category: 'evo',
      format_id: format.id, storage_text: 'Conservare al riparo dalla luce', claim_acidity: true }), 'article')
    const lot = await ok(await b.client.post('/finished-goods/lots/', { tank_id: tank.id, bulk_kg: '13.74', category: 'evo',
      lines: [{ format_id: format.id, units: 20 }] }), 'lot of the mill')
    return { run: lot.run, article: created }
  })
  await loginAs(page, 'office')
  await page.goto('/products?tab=prints')
  await page.locator('[data-test-subj="label-print-new"]').click()
  const flyout = page.locator('[data-test-subj="label-print-flyout"]')
  await expect(flyout.locator(`[data-test-subj="label-print-lot"] option[value="${run.id}"]`)).toBeAttached()
  await flyout.locator('[data-test-subj="label-print-lot"]').selectOption(String(run.id))
  await flyout.locator('[data-test-subj="label-print-article"]').selectOption(String(article.id))
  const panel = flyout.locator('[data-test-subj="label-lot-tmc"]')
  await expect(panel).toBeVisible()
  await panel.locator('[data-test-subj="label-lot-tmc-tmc_max_acidity"]').fill('0.40')
  await panel.locator('[data-test-subj="label-lot-tmc-tmc_max_peroxides"]').fill('12')
  // the TMC changes until the lot's first print
  const tmc = millDayAfter(600)
  await panel.locator('[data-test-subj="label-lot-best_before"]').fill(tmc)
  const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith(`/api/v1/labels/lots/${run.id}/label-data/`))
  await panel.locator('[data-test-subj="label-lot-tmc-save"]').click()
  const answer = await saved
  expect(answer.status(), await answer.text()).toBe(200)
  expect(answer.request().postDataJSON()).toMatchObject({ best_before: tmc, tmc_max_acidity: '0.40', tmc_max_peroxides: '12' })
  expect(await answer.json()).toMatchObject({ best_before: tmc, tmc_max_acidity: '0.40', tmc_max_peroxides: '12.0', tmc_max_waxes: null })
  await expect(panel.locator('[data-test-subj="label-lot-tmc-save"]')).toBeDisabled()
})
