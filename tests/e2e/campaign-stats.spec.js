const fs = require('fs')
const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')
const { api } = require('./helpers/fase2')

// F7 (docs/specs/fase-2-funzioni-competitor.md §4): campaign statistics. The data comes from
// the API (customers F7STATnn); the UI runs in English, the regexes cover both languages.
test.describe.configure({ timeout: 90_000 })

const PREFIX = 'F7STAT'
const subj = (page, id) => page.locator(`[data-test-subj="${id}"]`)

// "1,250.5 kg" (en-GB) or "1250,5 kg" (it-IT) -> 1250.5
function kgNumber(text) {
  const cleaned = String(text).replace(/\s*kg\s*$/i, '').trim()
  if (/,\d{1,3}$/.test(cleaned) && !/\.\d/.test(cleaned)) return Number(cleaned.replace(/\./g, '').replace(',', '.'))
  return Number(cleaned.replace(/,/g, ''))
}

// A validated weighing of exactly `netKg` olives: one crate, gross = net + the crate's tare.
async function weighingOf(client, customer, netKg, occurredAt) {
  const settings = await client.getJson('/weighing-settings/')
  const gross = (Number(netKg) + Number(settings.box_tare_kg)).toFixed(3)
  const weighing = await client.createValidatedWeighing({ customer, grossKg: gross, boxCount: 1, occurredAt })
  expect(Number(weighing.net_kg)).toBe(Number(netKg))
  return weighing
}

// The same day and month one year ago, at 10:00 in Rome (never after today's as_of).
function aYearAgo() {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date())
  const [year, month, day] = today.split('-').map(Number)
  const lastYear = month === 2 && day === 29 ? `${year - 1}-02-28` : `${year - 1}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return new Date(`${lastYear}T10:00:00+01:00`).toISOString()
}

async function openCampaigns(page) {
  await page.goto('/stats')
  await subj(page, 'cstats-tab').click()
  const tile = subj(page, 'cstats-kpi-weighed_kg')
  await expect(tile).toHaveAttribute('data-value', /\d/)
  return tile
}

const weighedKg = async (page) => Number(await subj(page, 'cstats-kpi-weighed_kg').getAttribute('data-value'))

test.describe('Statistiche di campagna', () => {
  test('STAT-1: the office reads the kg delivered, a 100 kg validated weighing raises the KPI by exactly 100 kg', async ({ page }) => {
    await loginAs(page, 'office')
    const client = api(page)
    const customer = await client.createCustomer(PREFIX)
    const tile = await openCampaigns(page)
    const before = await weighedKg(page)
    const shownBefore = kgNumber(await subj(page, 'cstats-kpi-weighed_kg-value').innerText())
    expect(shownBefore).toBeCloseTo(before, 3)

    await weighingOf(client, customer, '100', new Date(Date.now() - 60_000).toISOString())
    await page.reload()
    await subj(page, 'cstats-tab').click()
    await expect(tile).toHaveAttribute('data-value', /\d/)

    const after = await weighedKg(page)
    expect(Math.round((after - before) * 1000)).toBe(100_000)
    expect(kgNumber(await subj(page, 'cstats-kpi-weighed_kg-value').innerText())).toBeCloseTo(before + 100, 3)
  })

  test('STAT-2: two validated weighings of a year ago: the comparison shows the previous campaign and the deltas', async ({ page }) => {
    await loginAs(page, 'office')
    const client = api(page)
    const customer = await client.createCustomer(PREFIX)
    const when = aYearAgo()
    await weighingOf(client, customer, '120', when)
    await weighingOf(client, customer, '80', when)

    const campaigns = (await client.getJson('/campaigns/')).results
    const current = campaigns.find((item) => item.is_current)
    const previous = campaigns[campaigns.indexOf(current) + 1]
    expect(previous, 'the campaign of a year ago').toBeTruthy()
    const body = await client.getJson(`/stats/campaigns/?ids=${current.id},${previous.id}&as_of=${new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date()).slice(5)}`)
    expect(Number(body.campaigns[1].kpis.weighed_kg)).toBeGreaterThanOrEqual(200)

    await openCampaigns(page)
    await expect(subj(page, 'cstats-compare')).toHaveValue(String(previous.id))
    await expect(page.locator('[data-test-subj="cstats-as-of"] input')).toBeChecked()
    await expect(subj(page, 'cstats-period')).toContainText(previous.label)
    const delta = subj(page, 'cstats-kpi-weighed_kg-delta')
    await expect(delta).toBeVisible()
    const expected = body.campaigns[0].delta.weighed_kg
    if (expected === null) await expect(delta).toHaveText(/n\/a|n\.d\./)
    else await expect(delta).toHaveText(/^[+-−]?[\d.,]+%$/)
    await expect(subj(page, 'cstats-kpi-weighings')).toContainText(previous.label)
    await expect(subj(page, 'cstats-chart')).toBeVisible()
  })

  test('STAT-3: the customers table is sorted by kg; its CSV has the BOM and ";"', async ({ page }) => {
    await loginAs(page, 'office')
    await openCampaigns(page)
    const table = subj(page, 'cstats-customers')
    const rows = table.locator('tbody tr')
    await expect(rows.first()).toBeVisible()
    const header = await table.locator('thead th').allInnerTexts()
    const kgIndex = header.findIndex((text) => /Kg delivered|Kg conferiti/.test(text))
    expect(kgIndex).toBeGreaterThanOrEqual(0)
    const cells = await rows.locator(`td:nth-child(${kgIndex + 1})`).allInnerTexts()
    const values = cells.map((text) => kgNumber(text.split('\n').pop()))
    expect(values.length).toBeGreaterThan(0)
    expect(values).toEqual([...values].sort((a, b) => b - a))

    const download = page.waitForEvent('download')
    await subj(page, 'cstats-export-customers').click()
    const file = await (await download).path()
    const text = fs.readFileSync(file, 'utf8')
    expect(text.charCodeAt(0)).toBe(0xfeff)
    const [head, first] = text.slice(1).split('\r\n')
    expect(head.split(';').length).toBe(9)
    expect(head).toMatch(/^(Code|Codice);/)
    expect(first.split(';').length).toBe(9)
  })

  test('STAT-5: a customer name that starts like a formula is plain text in the CSV; the kilos stay a number', async ({ page }) => {
    await loginAs(page, 'office')
    const client = api(page)
    const customer = await client.createCustomer(PREFIX, { first_name: '=1+2' })
    expect(customer.full_name.startsWith('=1+2')).toBe(true)
    // yesterday, unless today opens the campaign (1 July): a minute ago then
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date())
    const when = today.endsWith('-07-01') ? Date.now() - 60_000 : Date.now() - 24 * 3600 * 1000
    await weighingOf(client, customer, '37', new Date(when).toISOString())

    await openCampaigns(page)
    // the CSV has every customer of the campaign (the table pages in the browser)
    const download = page.waitForEvent('download')
    await subj(page, 'cstats-export-customers').click()
    const text = fs.readFileSync(await (await download).path(), 'utf8')
    const line = text.slice(1).split('\r\n').find((item) => item.startsWith(`${customer.customer_number};`))
    expect(line, `the CSV line of ${customer.customer_number}`).toBeTruthy()
    const [, name, weighed] = line.split(';')
    expect(name).toBe(`'${customer.full_name}`) // the apostrophe: a spreadsheet reads text, never =1+2
    expect(weighed).toBe('37')
  })

  test('STAT-4: the tablet cannot open the statistics and the API answers 403', async ({ page }) => {
    await loginAs(page, 'tablet')
    await page.goto('/stats')
    await expect(page.getByText(/^(Unauthorized|Accesso non autorizzato)$/)).toBeVisible()
    await expect(subj(page, 'cstats-tab')).toHaveCount(0)
    const client = api(page)
    for (const path of ['/campaigns/', '/stats/campaigns/']) {
      expect((await client.get(path)).status(), path).toBe(403)
    }
  })
})
