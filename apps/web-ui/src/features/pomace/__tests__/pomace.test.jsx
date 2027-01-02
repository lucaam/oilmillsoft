import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

// the customer picker searches the API: a button that picks customer 22 stands for it
vi.mock('../../../ui/CustomerPicker', () => ({
  default: ({ onChange, 'data-test-subj': subj, wrapperProps }) => (
    <button type="button" data-test-subj={subj ?? wrapperProps?.['data-test-subj']} onClick={() => onChange(22)}>pick</button>
  ),
}))
// a PDF the backend renders opens in a tab: the call, not the tab
vi.mock('../../../lib/print', async (importOriginal) => ({ ...(await importOriginal()), openPdf: vi.fn() }))

import ByProductsPage from '../../../pages/ByProductsPage'
import PomaceTab from '../PomaceTab'
import VegetationWaterTab from '../VegetationWaterTab'
import SpreadingTab from '../SpreadingTab'
import SpreadingPolicyPanel from '../SpreadingPolicyPanel'
import PomacePolicyPanel from '../PomacePolicyPanel'
import { parseHa, parseKg, parseM3, subtractKg, writeBody } from '../pomaceApi'
import { openPdf } from '../../../lib/print'
import { findToast } from '../../../test/toasts'
import { renderUi } from '../../../test/renderUi'
import i18n from '../../../i18n'
import { addDays, formatDate, millToday } from '../../../lib/format'

// Pomace, vegetation water and spreading, tabs of the by-products page next to the pit: the three
// tabs with their reads and writes, the refusals by code, the policy panels.
const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const office = { role: 'office', policy_roles: { stock_adjustment_roles: 'admins' } }
const admin = { role: 'admin', policy_roles: { stock_adjustment_roles: 'admins' } }
const pit = { id: 3, code: 'NOC20', name: 'Nocciolino', kind: 'nocciolino', unit_weight_kg: '20.000', is_active: true,
  classification: 'by_product', classification_note: '', classified_by: null, classified_at: null, stock_units: 50, stock_kg: '1000.00', in_use: true }
const summary = (fields = {}) => ({
  sian_pomace_percent: '40.00', percent_configured: true, pomace_ownership_default: 'mill', pomace_value_per_tonne: null,
  mill_book_kg: '1000.00', campaign_production_kg: '400.00', customers: [], last_inventory: null, destinations: [], ...fields,
})
const movement = (fields = {}) => ({
  id: 7, kind: 'exit', direction: -1, kg: '1200.00', signed_kg: '-1200.00', occurred_at: '2026-11-25T10:00:00+01:00', campaign: '2026/27',
  owner: null, destination: 'pomace_plant', code: 'G3', counterparty: { id: 4, customer_number: 'C4', full_name: 'Sansificio Srl' },
  ticket: null, milling_batch_id: null, weighing_id: null, delivery_note: null, inventory_id: null, eer_code: '', fir_number: '', has_fir: false,
  carrier_text: '', delay_reason: '', reason: '', reverses_id: null, reversed_by_id: null, reversible: true, source_action: null, ddt_allowed: true,
  sian: { id: 30, status: 'draft', code: 'G3', needs_code: false, revision: 0 }, created_by: 'e2e.office', created_at: null, ...fields,
})
const container = (fields = {}) => ({
  id: 2, code: 'V1', name: 'Vasca 1', volume_m3: '50.000', comune_code: '072006', location: '', storage_notice_ref: '', storage_notice_date: null,
  is_default: true, is_active: true, notes: '', stock_m3: '5.000', oldest_on: '2026-11-01', age_days: 24, age_state: 'ok', warning_days: 25,
  storage_max_days: 30, ...fields,
})
const status = (fields = {}) => ({
  region: 'national', enabled: true, plant_cycle: 'continuous', limits: { vegetation_water: '80.000', wet_pomace: null }, notice_lead_days: 30,
  av_storage_warning_days: 25, storage_max_days: 30, year_start: '2026-11-25',
  rule_set: { id: 1, region: 'national', name: 'Nazionale L. 574/1996', year_mode: 'rolling_365', year_start_day: null, year_start_month: null, verified: false },
  ...fields,
})
const parcel = { id: 5, comune_code: '072006', section: '', sheet: '12', parcel: '345', area_ha: '2.0000', utilized_area_ha: null, holder: null,
  holder_text: 'Azienda Rossi', tenure: 'owned', excluded_near_water_source: false, excluded_near_inhabited_area: false, excluded_vegetable_crops: false,
  excluded_shallow_groundwater: false, excluded_frozen_or_saturated: false, exclusions: [], is_excluded: false, exclusions_checked_on: '2026-10-01',
  check_stale: false, is_active: true, notes: '' }

afterEach(() => {
  vi.unstubAllGlobals()
})

// a fetch that answers by "METHOD path" (exact) or a function; `calls` collects every request
function server(routes) {
  const calls = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const [path] = String(url).replace(/^.*\/api\/v1/, '').split('?')
    const method = init.method || 'GET'
    const body = init.body instanceof FormData ? init.body : (init.body ? JSON.parse(init.body) : null)
    calls.push({ method, path, url: String(url), body, headers: init.headers })
    const answer = routes[`${method} ${path}`]
    if (answer === undefined) return json({ results: [], count: 0 })
    const value = typeof answer === 'function' ? answer({ method, path, body, url: String(url) }) : answer
    if (value?.__raw) return value.__raw // a file: its own headers and blob
    return Array.isArray(value) && typeof value[1] === 'number' ? json(value[0], value[1]) : json(value)
  }))
  return calls
}

const wrap = (node, url = '/') => renderUi(node, { route: url })

function Address() {
  return <output data-test-subj="address">{useLocation().search}</output>
}

describe('pomaceApi', () => {
  it('parses the decimals as the API strings, never floats', () => {
    expect([parseKg('12,5'), parseKg('0'), parseKg('1.234'), parseKg('0', { allowZero: true })]).toEqual(['12.5', null, null, '0'])
    expect([parseM3('2.000'), parseM3('2.0001'), parseHa('1.2500'), parseHa('abc')]).toEqual(['2.000', null, '1.2500', null])
    expect([subtractKg('4700.00', '5000.00'), subtractKg('5200', '5000.00'), subtractKg('0', '-200.00')]).toEqual(['-300.00', '200.00', '200.00'])
  })

  it('sends a file as multipart and the rest as JSON', () => {
    expect(writeBody({ kg: '1.00' })).toEqual({ kg: '1.00' })
    const form = writeBody({ kg: '1.00', empty: '', flag: true }, { fir_file: new File(['x'], 'fir.pdf') })
    expect([form.get('kg'), form.get('empty'), form.get('flag'), form.get('fir_file').name]).toEqual(['1.00', null, 'true', 'fir.pdf'])
  })
})

describe('ByProductsPage with the pomace tabs', () => {
  it('puts the three tabs after the pit\'s and opens each in place of the pit', async () => {
    server({
      'GET /byproducts/': [pit],
      'GET /pomace/summary/': summary(),
      'GET /vegetation-water/containers/': [container()],
      'GET /spreading/status/': status({ enabled: false, rule_set: null }),
    })
    wrap(<><ByProductsPage user={office} /><Address /></>, '/byproducts')
    await screen.findByTestId('byprod-stock-NOC20')
    const tabs = [...document.querySelectorAll('[data-test-subj^="byprod-tab-"]')]
    expect(tabs.map((tab) => tab.getAttribute('data-test-subj').replace('byprod-tab-', '')))
      .toEqual(['stock', 'sales', 'products', 'report', 'pomace', 'vegetation_water', 'spreading'])
    fireEvent.click(screen.getByTestId('byprod-tab-pomace'))
    expect(await screen.findByTestId('pomace-book-kg')).toHaveTextContent('1000 kg')
    expect(screen.getByTestId('address')).toHaveTextContent('tab=pomace')
    expect(screen.queryByTestId('byprod-stock-NOC20')).toBeNull()
    fireEvent.click(screen.getByTestId('byprod-tab-vegetation_water'))
    expect(await screen.findByTestId('vegwater-container-V1')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('byprod-tab-spreading'))
    expect(await screen.findByTestId('spreading-off')).toBeInTheDocument()
  })
})

describe('PomaceTab', () => {
  it('without the SIAN percentage says so and disables the writes', async () => {
    server({ 'GET /pomace/summary/': summary({ percent_configured: false, sian_pomace_percent: null }), 'GET /pomace/movements/': { results: [], count: 0 } })
    wrap(<PomaceTab user={office} />)
    expect(await screen.findByTestId('pomace-percent-missing')).toBeInTheDocument()
    expect(screen.getByTestId('pomace-exit-new')).toBeDisabled()
    expect(screen.getByTestId('pomace-inventory-new')).toBeDisabled()
    expect(screen.queryByTestId('pomace-opening-new')).toBeNull() // stock.adjust: the administrators
  })

  it('says the declared percentage and the last inventory\'s day as people write them', async () => {
    server({ 'GET /pomace/summary/': summary({ last_inventory: { id: 4, counted_on: '2026-11-25', counted_kg: '900.00' } }), 'GET /pomace/movements/': { results: [], count: 0 } })
    wrap(<PomaceTab user={office} />)
    expect(await screen.findByTestId('pomace-percent')).toHaveTextContent(/^Percentuale dichiarata40,00%$/)
    expect(screen.getByText('25/11/26')).toBeInTheDocument()
    expect(screen.queryByText('2026-11-25')).toBeNull()
  })

  it('shows the movements with their code and SIAN draft, the DDT action and no reversal for the office', async () => {
    server({ 'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [movement()], count: 1 } })
    wrap(<PomaceTab user={office} />)
    const row = await screen.findByTestId('pomace-movement-row-7')
    expect(within(row).getByTestId('pomace-kind-7')).toHaveTextContent('Uscita · Sansificio o altra ditta italiana')
    expect(within(row).getByTestId('pomace-sian-7')).toHaveTextContent('G3 · bozza')
    expect(within(row).getByTestId('pomace-ddt-7')).toBeInTheDocument()
    expect(within(row).queryByTestId('pomace-reverse-7')).toBeNull()
    expect(screen.getByText(/^Se non si indica altro, la sansa del conto terzi resta al frantoio\./)).toBeInTheDocument()
  })

  it('an exit to a pomace plant needs the counterparty and warns beyond the book stock', async () => {
    const calls = server({
      'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [], count: 0 },
      'GET /customers/': { results: [{ id: 4, customer_number: 'C4', full_name: 'Sansificio Srl' }], count: 1 },
      'POST /pomace/exits/': [movement({ warnings: [{ code: 'pomace_theoretical_negative', severity: 'warning', available_kg: '1000.00', required_kg: '1200.00' }] }), 201],
    })
    wrap(<PomaceTab user={office} />)
    fireEvent.click(await screen.findByTestId('pomace-exit-new'))
    const flyout = await screen.findByTestId('pomace-exit-flyout')
    fireEvent.change(within(flyout).getByTestId('pomace-exit-kg'), { target: { value: '1200' } })
    expect(within(flyout).getByTestId('pomace-exit-save')).toBeDisabled() // the counterparty of a G3
    expect(flyout).toHaveTextContent('Codice SIAN: G3')
    fireEvent.change(within(flyout).getByTestId('pomace-exit-destination'), { target: { value: 'own_reuse' } })
    expect(flyout).toHaveTextContent('Codice SIAN: G9')
    fireEvent.click(within(flyout).getByTestId('pomace-exit-save'))
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.path === '/pomace/exits/')).toBe(true))
    const post = calls.find((call) => call.method === 'POST')
    expect(post.body).toEqual({ destination: 'own_reuse', kg: '1200' })
    expect(post.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    const toast = await findToast('Uscita registrata')
    expect(toast).toHaveAttribute('data-toast-color', 'yellow')
    expect(toast).toHaveTextContent('oltre la giacenza teorica')
  })

  it('a waste exit goes as multipart with EER, FIR number and FIR file', async () => {
    const calls = server({ 'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [], count: 0 },
      'POST /pomace/exits/': [movement({ destination: 'waste', warnings: [] }), 201] })
    wrap(<PomaceTab user={office} />)
    fireEvent.click(await screen.findByTestId('pomace-exit-new'))
    const flyout = await screen.findByTestId('pomace-exit-flyout')
    fireEvent.change(within(flyout).getByTestId('pomace-exit-destination'), { target: { value: 'waste' } })
    fireEvent.change(within(flyout).getByTestId('pomace-exit-kg'), { target: { value: '300' } })
    fireEvent.change(within(flyout).getByTestId('pomace-exit-eer'), { target: { value: '020301' } })
    fireEvent.change(within(flyout).getByTestId('pomace-exit-fir-number'), { target: { value: 'FIR 1' } })
    expect(within(flyout).getByTestId('pomace-exit-save')).toBeDisabled()
    const input = flyout.querySelector('input[type="file"]')
    fireEvent.change(input, { target: { files: [new File(['%PDF'], 'fir.pdf', { type: 'application/pdf' })] } })
    fireEvent.click(within(flyout).getByTestId('pomace-exit-save'))
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true))
    const form = calls.find((call) => call.method === 'POST').body
    expect(form).toBeInstanceOf(FormData)
    expect([form.get('destination'), form.get('kg'), form.get('eer_code'), form.get('fir_number'), form.get('fir_file').name])
      .toEqual(['waste', '300', '020301', 'FIR 1', 'fir.pdf'])
  })

  it('a refusal shows its translated code and the flyout stays open', async () => {
    server({ 'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [], count: 0 },
      'POST /pomace/exits/': [{ detail: 'x', code: 'fir_required', missing: ['fir_file'] }, 400] })
    wrap(<PomaceTab user={office} />)
    fireEvent.click(await screen.findByTestId('pomace-exit-new'))
    const flyout = await screen.findByTestId('pomace-exit-flyout')
    fireEvent.change(within(flyout).getByTestId('pomace-exit-destination'), { target: { value: 'own_reuse' } })
    fireEvent.change(within(flyout).getByTestId('pomace-exit-kg'), { target: { value: '10' } })
    fireEvent.click(within(flyout).getByTestId('pomace-exit-save'))
    expect(await within(flyout).findByTestId('pomace-exit-error')).toHaveTextContent('Mancano: fir_file')
    expect(screen.queryAllByTestId('toast')).toEqual([])
  })

  it('the inventory shows the book stock of the day and the code of the difference', async () => {
    const calls = server({ 'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [], count: 0 },
      'GET /pomace/inventories/preview/': { counted_on: '2026-11-25', theoretical_kg: '5000.00' },
      'POST /pomace/inventories/': [{ id: 1 }, 201] })
    wrap(<PomaceTab user={admin} />)
    fireEvent.click(await screen.findByTestId('pomace-inventory-new'))
    const modal = await screen.findByTestId('pomace-inventory-modal')
    await waitFor(() => expect(within(modal).getByTestId('pomace-inventory-book')).toHaveTextContent('5000 kg'))
    fireEvent.change(within(modal).getByTestId('pomace-inventory-physical'), { target: { value: '4700' } })
    expect(within(modal).getByTestId('pomace-inventory-preview')).toHaveTextContent('300 kg: bozza G6')
    fireEvent.click(within(modal).getByTestId('pomace-inventory-save'))
    await waitFor(() => expect(calls.find((call) => call.method === 'POST')?.body).toMatchObject({ physical_kg: '4700' }))
    expect(screen.getByTestId('pomace-opening-new')).toBeInTheDocument() // the administrator adjusts
  })
})

describe('VegetationWaterTab', () => {
  it('shows the age of the oldest water and the callout beyond the storage limit', async () => {
    server({ 'GET /vegetation-water/containers/': [container({ age_days: 31, age_state: 'over' })], 'GET /vegetation-water/movements/': { results: [], count: 0 } })
    wrap(<VegetationWaterTab user={office} />)
    expect(await screen.findByTestId('vegwater-age-V1')).toHaveAttribute('data-state', 'over')
    expect(screen.getByTestId('vegwater-over-callout')).toHaveTextContent('V1')
    expect(screen.getByTestId('vegwater-stock-V1')).toHaveTextContent('5,000 m³')
  })

  // the warning days are the policy's (25 by default, an administrator changes them): the badge
  // and the line under the table follow the server, never a number of the page
  it('marks the age with the server\'s state and days, with an icon besides the colour', async () => {
    server({
      'GET /vegetation-water/containers/': [
        container({ code: 'AV1', age_days: 3, age_state: 'ok', warning_days: 28 }),
        container({ id: 3, code: 'AV2', age_days: 27, age_state: 'ok', warning_days: 28 }),
        container({ id: 4, code: 'AV3', age_days: 29, age_state: 'warning', warning_days: 28 }),
        container({ id: 5, code: 'AV4', age_days: 31, age_state: 'over', warning_days: 28 }),
      ],
      'GET /vegetation-water/movements/': { results: [], count: 0 },
    })
    wrap(<VegetationWaterTab user={office} />)
    const fresh = await screen.findByTestId('vegwater-age-AV2')
    const old = screen.getByTestId('vegwater-age-AV3')
    const over = screen.getByTestId('vegwater-age-AV4')
    expect([fresh, old, over].map((badge) => badge.getAttribute('data-state'))).toEqual(['ok', 'warning', 'over'])
    expect(fresh.getAttribute('style')).toContain('--mantine-color-green-light')
    expect(old.getAttribute('style')).toContain('--mantine-color-yellow-light')
    expect(over.getAttribute('style')).toContain('--mantine-color-red-light')
    expect([fresh.querySelector('svg'), screen.getByTestId('vegwater-age-AV1').querySelector('svg')]).toEqual([null, null])
    // the warning and the limit passed apart by the shape of the icon and by the words read out,
    // not by the colour alone (WCAG 1.4.1)
    expect(old.querySelector('svg')).toHaveClass('tabler-icon-alert-triangle')
    expect(over.querySelector('svg')).toHaveClass('tabler-icon-circle-x')
    expect(fresh).toHaveTextContent(/^27 giorni/)
    expect(old).toHaveTextContent(/^Avviso: 29 giorni/)
    expect(over).toHaveTextContent(/^Oltre il limite: 31 giorni/)
    expect(screen.getByTestId('vegwater-age-help')).toHaveTextContent('avviso da 28 giorni, limite di 30 giorni')
  })

  it('says no warning days without a container to read them from', async () => {
    server({ 'GET /vegetation-water/containers/': [], 'GET /vegetation-water/movements/': { results: [], count: 0 } })
    wrap(<VegetationWaterTab user={office} />)
    expect(await screen.findByText('Nessun contenitore')).toBeInTheDocument()
    expect(screen.queryByTestId('vegwater-age-help')).toBeNull()
  })

  it('a waste exit of the water needs EER, FIR and its file; a measure prevails over the estimate', async () => {
    const estimate = { id: 9, container: { id: 2, code: 'V1' }, kind: 'production', direction: 1, m3: '2.000', signed_m3: '2.000', measured: false,
      occurred_at: '2026-11-25T10:00:00+01:00', campaign: '2026/27', milling_batch_id: 4, ticket: { id: 3, queue_number: 12 }, counterparty: null,
      eer_code: '', fir_number: '', has_fir: false, carrier_text: '', transport_document: '', pair_id: null, reverses_id: null, reversed_by_id: null,
      reversible: false, reason: '', created_by: null, created_at: null }
    const calls = server({ 'GET /vegetation-water/containers/': [container()], 'GET /vegetation-water/movements/': { results: [estimate], count: 1 },
      'POST /vegetation-water/movements/': [{ ...estimate, id: 10, measured: true, warnings: [] }, 201] })
    wrap(<VegetationWaterTab user={office} />)
    fireEvent.click(await screen.findByTestId('vegwater-movement-new'))
    let modal = await screen.findByTestId('vegwater-movement-modal')
    fireEvent.change(within(modal).getByTestId('vegwater-movement-m3'), { target: { value: '1' } })
    expect(within(modal).getByTestId('vegwater-movement-save')).toBeDisabled()
    fireEvent.click(within(modal).getByTestId('vegwater-movement-cancel'))
    fireEvent.click(screen.getByTestId('vegwater-measure-9'))
    modal = await screen.findByTestId('vegwater-movement-modal')
    fireEvent.change(within(modal).getByTestId('vegwater-movement-m3'), { target: { value: '2.350' } })
    fireEvent.click(within(modal).getByTestId('vegwater-movement-save'))
    await waitFor(() => expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ container_id: 2, kind: 'production', m3: '2.350',
      milling_batch_id: 4 }))
  })
})

describe('SpreadingTab', () => {
  it('says the spreading is off without a region and asks nothing else', async () => {
    const calls = server({ 'GET /spreading/status/': status({ enabled: false, rule_set: null, region: null }) })
    wrap(<SpreadingTab user={office} />)
    expect(await screen.findByTestId('spreading-off')).toHaveTextContent('Spandimento disattivato')
    expect(calls.map((call) => call.path)).toEqual(['/spreading/status/'])
  })

  it('shows the rules in force and refuses a spreading by its code', async () => {
    const sent = { id: 8, comune_code: '072006', status: 'sent', sent_on: '2026-11-01', protocol_number: 'PG 1', form: 'AVS', period_from: '2026-12-01',
      period_to: '2027-03-31', planned_m3: { vegetation_water: '100.000', wet_pomace: '0.000' }, has_report: false,
      plots: [{ id: 1, parcel_id: 5, material: 'vegetation_water', planned_m3: '100.000' }] }
    const calls = server({
      'GET /spreading/status/': status(), 'GET /spreading/parcels/': [parcel], 'GET /spreading/notices/': { results: [sent], count: 1 },
      'GET /spreading/events/': { results: [], count: 0 }, 'GET /vegetation-water/containers/': [container()],
      'POST /spreading/events/': [{ detail: 'x', code: 'notice_too_recent', lead_days: 30, earliest_on: '2026-12-01' }, 409],
    })
    wrap(<SpreadingTab user={office} />)
    expect(await screen.findByTestId('spreading-rule-set')).toHaveTextContent('Nazionale L. 574/1996')
    expect(screen.getByTestId('spreading-limit-vegetation_water')).toHaveTextContent('80,000 m³/ha')
    expect(screen.getByTestId('spreading-limit-wet_pomace')).toHaveTextContent('non definito')
    expect(screen.getByTestId('spreading-parcel-cadastre-5')).toHaveTextContent('072006 · 12/345')
    fireEvent.click(screen.getByTestId('spreading-subtab-events'))
    fireEvent.click(screen.getByTestId('spreading-event-new'))
    const modal = await screen.findByTestId('spreading-event-modal')
    fireEvent.change(within(modal).getByTestId('spreading-event-m3'), { target: { value: '10' } })
    // the conditions of the day (art. 5 c, e): both declared, never ticked in advance
    expect(within(modal).getByTestId('spreading-event-save')).toBeDisabled()
    fireEvent.click(within(modal).getByTestId('spreading-event-declared_no_vegetable_crops'))
    expect(within(modal).getByTestId('spreading-event-save')).toBeDisabled()
    fireEvent.click(within(modal).getByTestId('spreading-event-declared_soil_suitable'))
    fireEvent.click(within(modal).getByTestId('spreading-event-save'))
    expect(await within(modal).findByTestId('spreading-event-error')).toHaveTextContent('almeno 30 giorni prima: si può spandere dal 01/12/26')
    expect(calls.find((call) => call.method === 'POST').body).toMatchObject({ parcel_id: 5, material: 'vegetation_water', m3: '10', container_id: 2,
      declared_no_vegetable_crops: true, declared_soil_suitable: true })
    expect(screen.getByTestId('spreading-wet-pomace-note')).toHaveTextContent('la legge le tratta come le acque')
  })

  const draft = { id: 9, comune_code: '072006', status: 'draft', sent_on: null, protocol_number: '', form: 'AVS', period_from: '2026-12-01',
    period_to: '2027-03-31', year_from: '2026-12-01', year_to: '2027-11-30', planned_m3: { vegetation_water: '10.000', wet_pomace: '0.000' },
    has_report: false, plots: [{ id: 1, parcel_id: 5, material: 'vegetation_water', planned_m3: '10.000' }] }

  it('sends a notice without its technical report only once confirmed, and names a refusal outside the notice\'s year', async () => {
    const calls = server({
      'GET /spreading/status/': status(), 'GET /spreading/parcels/': [parcel], 'GET /spreading/notices/': { results: [draft], count: 1 },
      'GET /spreading/events/': { results: [], count: 0 }, 'GET /vegetation-water/containers/': [container()],
      'POST /spreading/notices/9/send/': { ...draft, status: 'sent', sent_on: '2026-11-25', warnings: [{ code: 'technical_report_missing', severity: 'warning' }] },
      'POST /spreading/events/': [{ detail: 'x', code: 'notice_missing', reason: 'outside_notice_year', year_from: '2025-01-10', year_to: '2026-01-09' }, 409],
    })
    wrap(<SpreadingTab user={office} />)
    fireEvent.click(await screen.findByTestId('spreading-subtab-notices'))
    expect(screen.getByTestId('spreading-notice-report-missing-9')).toHaveTextContent('Manca') // an AVS too (art. 3)
    expect(screen.getByTestId('spreading-notice-period-9')).toHaveTextContent('01/12/26 → 30/11/27')
    fireEvent.click(screen.getByTestId('spreading-notice-send-9'))
    const modal = await screen.findByTestId('spreading-send-modal')
    expect(within(modal).getByTestId('spreading-send-report-missing')).toHaveTextContent('Ogni comunicazione va con la relazione tecnica')
    expect(within(modal).getByTestId('spreading-send-save')).toBeDisabled()
    fireEvent.click(within(modal).getByTestId('spreading-send-confirm-report'))
    fireEvent.click(within(modal).getByTestId('spreading-send-save'))
    await waitFor(() => expect(calls.find((call) => call.method === 'POST')?.body).toMatchObject({ acknowledge: ['technical_report_missing'] }))
    expect(await findToast('Comunicazione segnata come inviata')).toHaveAttribute('data-toast-color', 'yellow')
    fireEvent.click(screen.getByTestId('spreading-subtab-events'))
    fireEvent.click(screen.getByTestId('spreading-event-new'))
    const event = await screen.findByTestId('spreading-event-modal')
    fireEvent.change(within(event).getByTestId('spreading-event-m3'), { target: { value: '1' } })
    fireEvent.click(within(event).getByTestId('spreading-event-declared_no_vegetable_crops'))
    fireEvent.click(within(event).getByTestId('spreading-event-declared_soil_suitable'))
    fireEvent.click(within(event).getByTestId('spreading-event-save'))
    expect(await within(event).findByTestId('spreading-event-error')).toHaveTextContent("vale per l'anno di spandimento dal 10/01/25 al 09/01/26")
  })

  it('records a mayor\'s ordinance, names those in force and lets the administrator revoke one', async () => {
    const ordinance = { id: 3, comune_code: '072006', reference: 'Ord. 12/2026', issued_on: '2026-11-20', valid_from: '2026-11-21', valid_to: null,
      suspended: true, limits: { vegetation_water: null, wet_pomace: null }, notes: '', revoked_at: null, revoke_reason: '', created_at: null }
    const calls = server({
      'GET /spreading/status/': status({ ordinances: [ordinance] }), 'GET /spreading/parcels/': [parcel], 'GET /spreading/notices/': { results: [], count: 0 },
      'GET /spreading/events/': { results: [], count: 0 }, 'GET /vegetation-water/containers/': [container()], 'GET /spreading/ordinances/': [ordinance],
      'POST /spreading/ordinances/': [{ ...ordinance, id: 4 }, 201],
      'POST /spreading/ordinances/3/revoke/': { ...ordinance, revoked_at: '2026-11-25T10:00:00+01:00' },
    })
    wrap(<SpreadingTab user={admin} />)
    expect(await screen.findByTestId('spreading-ordinances-in-force')).toHaveTextContent('072006: Ord. 12/2026 (sospende lo spandimento)')
    fireEvent.click(screen.getByTestId('spreading-subtab-ordinances'))
    expect(screen.getByTestId('spreading-ordinance-3')).toHaveTextContent('21/11/26 → fino alla revoca')
    fireEvent.click(screen.getByTestId('spreading-ordinance-new'))
    const modal = await screen.findByTestId('spreading-ordinance-modal')
    fireEvent.change(within(modal).getByTestId('spreading-ordinance-reference'), { target: { value: 'Ord. 13/2026' } })
    expect(within(modal).getByTestId('spreading-ordinance-save')).toBeDisabled() // neither a suspension nor a limit
    fireEvent.change(within(modal).getByTestId('spreading-ordinance-av_limit_m3_ha'), { target: { value: '20' } })
    fireEvent.click(within(modal).getByTestId('spreading-ordinance-save'))
    await waitFor(() => expect(calls.find((call) => call.method === 'POST' && call.path === '/spreading/ordinances/')?.body).toMatchObject({
      comune_code: '072006', reference: 'Ord. 13/2026', suspended: false, av_limit_m3_ha: '20', wet_pomace_limit_m3_ha: null, valid_to: null }))
    await waitFor(() => expect(screen.queryByTestId('spreading-ordinance-modal')).toBeNull())
    fireEvent.click(screen.getByTestId('spreading-ordinance-revoke-3'))
    expect(await screen.findByTestId('spreading-revoke-modal')).toBeInTheDocument()
  })

  it('the office records an ordinance but does not revoke it', async () => {
    const ordinance = { id: 3, comune_code: '072006', reference: 'Ord. 12/2026', issued_on: '2026-11-20', valid_from: '2026-11-21', valid_to: '2026-12-31',
      suspended: false, limits: { vegetation_water: '20.000', wet_pomace: null }, notes: '', revoked_at: null, revoke_reason: '', created_at: null }
    server({ 'GET /spreading/status/': status(), 'GET /spreading/parcels/': [parcel], 'GET /spreading/notices/': { results: [], count: 0 },
      'GET /spreading/events/': { results: [], count: 0 }, 'GET /spreading/ordinances/': [ordinance] })
    wrap(<SpreadingTab user={office} />)
    fireEvent.click(await screen.findByTestId('spreading-subtab-ordinances'))
    expect(screen.getByTestId('spreading-ordinance-effect-3')).toHaveTextContent('Acque di vegetazione a 20,000 m³/ha')
    expect(screen.getByTestId('spreading-ordinance-new')).toBeEnabled()
    expect(screen.queryByTestId('spreading-ordinance-revoke-3')).toBeNull()
  })
})

describe('the storage notice and the DDT to the own site', () => {
  it('marks a container without the storage notice to the mayor (art. 6)', async () => {
    server({ 'GET /vegetation-water/containers/': [container(), container({ id: 3, code: 'V2', storage_notice_ref: 'Prot. 1', storage_notice_missing: false })]
      .map((row) => ({ storage_notice_missing: !row.storage_notice_ref, ...row })), 'GET /vegetation-water/movements/': { results: [], count: 0 } })
    wrap(<VegetationWaterTab user={office} />)
    expect(await screen.findByTestId('vegwater-storage-notice-missing-V1')).toHaveTextContent('Senza comunicazione di stoccaggio')
    expect(screen.queryByTestId('vegwater-storage-notice-missing-V2')).toBeNull()
  })

  it('the DDT of a G9 exit without a counterparty goes to the mill\'s own site; an exit in a spreading is not reversed', async () => {
    server({ 'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [
      movement({ destination: 'own_reuse', code: 'G9', counterparty: null }),
      movement({ id: 8, destination: 'own_reuse', code: 'G9', counterparty: null, reversible: false, spreading_event_id: 41, ddt_allowed: false }),
    ], count: 2 } })
    wrap(<PomaceTab user={admin} />)
    fireEvent.click(await screen.findByTestId('pomace-ddt-7'))
    const modal = await screen.findByTestId('pomace-ddt-form-modal')
    expect(within(modal).getByTestId('pomace-ddt-form-to')).toHaveTextContent('sede propria del frantoio')
    const row = screen.getByTestId('pomace-movement-row-8')
    expect(within(row).queryByTestId('pomace-reverse-8')).toBeNull()
    expect(within(row).getByTestId('pomace-in-event-8')).toHaveTextContent('n. 41')
  })
})

describe('the policy panels', () => {
  const policy = { sian_pomace_percent: null, pomace_ownership_default: 'mill', pomace_value_per_tonne: null, byproduct_unverified_sale: 'confirm',
    updated_at: null, updated_by_username: null }

  it('the administrator sets the pomace percentage and the owner', async () => {
    const calls = server({ 'GET /admin-policy/byproducts/': policy,
      'PATCH /admin-policy/byproducts/': ({ body }) => ({ ...policy, ...body, sian_pomace_percent: '40.00' }) })
    const onSaved = vi.fn()
    wrap(<PomacePolicyPanel user={admin} onSaved={onSaved} />)
    fireEvent.change(await screen.findByTestId('policy-pomace-sian_pomace_percent'), { target: { value: '40' } })
    expect(screen.getByTestId('policy-pomace-panel')).toHaveTextContent('Di norma il frantoio; una partita può dire altrimenti.')
    fireEvent.click(screen.getByLabelText('cliente'))
    fireEvent.click(screen.getByTestId('policy-pomace-save'))
    expect(await screen.findByTestId('policy-pomace-saved')).toBeInTheDocument()
    expect(calls.find((call) => call.method === 'PATCH').body).toEqual({ sian_pomace_percent: '40', pomace_ownership_default: 'customer',
      pomace_value_per_tonne: null })
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('the office reads the pomace rules only', async () => {
    server({ 'GET /admin-policy/byproducts/': policy })
    wrap(<PomacePolicyPanel user={office} />)
    expect(await screen.findByTestId('policy-pomace-read-only')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-pomace-save')).toBeNull()
  })

  it('the spreading region turns the spreading on and the rule sets are listed', async () => {
    const calls = server({
      'GET /admin-policy/spreading/': { spreading_region: '', av_storage_warning_days: 25, updated_at: null, updated_by_username: null },
      'GET /spreading/rule-sets/': [{ id: 1, region: 'national', name: 'Nazionale L. 574/1996', valid_from: '1996-11-27', av_traditional_m3_ha: '50.000',
        av_continuous_m3_ha: '80.000', av_mixed_m3_ha: '50.000', wet_pomace_traditional_m3_ha: null, wet_pomace_continuous_m3_ha: null,
        notice_lead_days: 30, year_mode: 'rolling_365', verified: false, notes: "Sanse umide: l'art. 1 c. 2 estende loro le norme sulle acque" }],
      'PATCH /admin-policy/spreading/': ({ body }) => ({ ...body, updated_at: null, updated_by_username: 'admin' }),
    })
    wrap(<SpreadingPolicyPanel user={admin} />)
    expect(await screen.findByTestId('policy-spreading-rule-set-national')).toHaveTextContent('50,000 m³ / 80,000 m³ / 50,000 m³')
    expect(screen.getByTestId('policy-spreading-rule-set-notes-national')).toHaveTextContent('art. 1 c. 2')
    fireEvent.change(screen.getByTestId('policy-spreading-spreading_region'), { target: { value: 'national' } })
    fireEvent.click(screen.getByTestId('policy-spreading-save'))
    expect(await screen.findByTestId('policy-spreading-saved')).toBeInTheDocument()
    expect(calls.find((call) => call.method === 'PATCH').body).toEqual({ spreading_region: 'national', av_storage_warning_days: 25 })
  })

  it('renders nothing for the roles outside the staff', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container: node } = wrap(<><PomacePolicyPanel user={{ role: 'viewer' }} /><SpreadingPolicyPanel user={{ role: 'tablet' }} /></>)
    expect(node.querySelector('[data-test-subj^="policy-"]')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

const posts = (calls) => calls.filter((call) => call.method !== 'GET')
const inventory = (fields = {}) => ({ id: 1, counted_on: '2026-11-20', theoretical_kg: '5000.00', physical_kg: '4700.00', difference_kg: '-300.00',
  code: 'G6', has_report: false, voided_at: null, ...fields })

describe('the pomace tab, its writes', () => {
  const base = (extra = {}) => ({ 'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [movement()], count: 1 },
    'GET /pomace/inventories/': { results: [inventory()], count: 1 }, ...extra })

  it('a failed load is an error with a retry, never an empty register', async () => {
    let calls = 0
    server({ ...base(), 'GET /pomace/summary/': () => {
      calls += 1
      return calls === 1 ? [{ detail: 'boom' }, 500] : summary()
    } })
    wrap(<PomaceTab user={office} />)
    expect(await screen.findByTestId('pomace-load-error')).toHaveTextContent('boom')
    expect(screen.queryByTestId('pomace-movements')).toBeNull()
    fireEvent.click(screen.getByTestId('pomace-retry'))
    expect(await screen.findByTestId('pomace-movement-row-7')).toBeInTheDocument()
  })

  it('the administrator reverses a movement with its reason', async () => {
    const calls = server(base({ 'POST /pomace/movements/7/reverse/': [movement({ id: 8 }), 201] }))
    wrap(<PomaceTab user={admin} />)
    fireEvent.click(within(await screen.findByTestId('pomace-movement-row-7')).getByTestId('pomace-reverse-7'))
    const modal = await screen.findByTestId('pomace-reverse-modal')
    fireEvent.change(within(modal).getByTestId('pomace-reverse-reason'), { target: { value: 'corto' } })
    fireEvent.click(within(modal).getByTestId('pomace-reverse-confirm'))
    expect(posts(calls)).toEqual([]) // ten characters at least
    fireEvent.change(within(modal).getByTestId('pomace-reverse-reason'), { target: { value: 'Uscita registrata due volte' } })
    fireEvent.click(within(modal).getByTestId('pomace-reverse-confirm'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ path: '/pomace/movements/7/reverse/', body: { reason: 'Uscita registrata due volte' } })
    expect(posts(calls)[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(await findToast('Movimento stornato')).toHaveAttribute('data-toast-color', 'green')
  })

  it('the administrator voids an inventory with its reason', async () => {
    const calls = server(base({ 'POST /pomace/inventories/1/void/': inventory({ voided_at: '2026-11-25T10:00:00+01:00' }) }))
    wrap(<PomaceTab user={admin} />)
    expect(await screen.findByTestId('pomace-inventory-difference-1')).toHaveTextContent('-300 kg · G6')
    fireEvent.click(screen.getByTestId('pomace-inventory-void-1'))
    const modal = await screen.findByTestId('pomace-inventory-void-modal')
    fireEvent.change(within(modal).getByTestId('pomace-inventory-void-reason'), { target: { value: 'Conta sbagliata del magazzino' } })
    fireEvent.click(within(modal).getByTestId('pomace-inventory-void-confirm'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ path: '/pomace/inventories/1/void/', body: { reason: 'Conta sbagliata del magazzino' } })
    expect(await findToast('Inventario annullato')).toBeInTheDocument()
  })

  it('records the pomace a customer takes, from a partita whose customer keeps it', async () => {
    const partita = { ticket_id: 11, queue_number: 12, campaign: '2026/27', customer: { id: 22, customer_number: 'C0012', full_name: 'Mario Bianchi' },
      production_kg: '400.00', returned_kg: '50.00' }
    const calls = server(base({ 'GET /pomace/partite/': { results: [partita], count: 1 },
      'POST /pomace/customer-returns/': [movement({ id: 9, kind: 'customer_return', warnings: [] }), 201] }))
    wrap(<PomaceTab user={office} />)
    fireEvent.click(await screen.findByTestId('pomace-return-new'))
    const modal = await screen.findByTestId('pomace-return-modal')
    await waitFor(() => expect(within(modal).getByTestId('pomace-return-partita')).toHaveTextContent('Partita 12 · C0012 Mario Bianchi'))
    expect(modal).toHaveTextContent('Prodotta 400 kg, già ritirata 50 kg.')
    expect(calls.some((call) => call.url.includes('/pomace/partite/?customer_keeps=true&page_size=200'))).toBe(true)
    fireEvent.change(within(modal).getByTestId('pomace-return-kg'), { target: { value: '100,5' } })
    fireEvent.click(within(modal).getByTestId('pomace-return-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ path: '/pomace/customer-returns/', body: { ticket_id: 11, kg: '100.5' } })
    expect(await findToast('Ritiro registrato')).toBeInTheDocument()
  })

  it('offers every partita whose customer keeps the pomace, following the pages of the server', async () => {
    const partita = (ticketId, number) => ({ ticket_id: ticketId, queue_number: number, campaign: '2026/27',
      customer: { id: 22, customer_number: 'C0012', full_name: 'Mario Bianchi' }, production_kg: '400.00', returned_kg: '0.00' })
    const calls = server(base({ 'GET /pomace/partite/': ({ url }) => (new URL(url, 'http://localhost').searchParams.get('page') === '2'
      ? { count: 2, next: null, previous: 'http://localhost/api/v1/pomace/partite/?customer_keeps=true&page_size=200', results: [partita(5, 6)] }
      : { count: 2, next: 'http://localhost/api/v1/pomace/partite/?customer_keeps=true&page=2&page_size=200', previous: null, results: [partita(11, 12)] }),
    'POST /pomace/customer-returns/': [movement({ id: 9, kind: 'customer_return', warnings: [] }), 201] }))
    wrap(<PomaceTab user={office} />)
    fireEvent.click(await screen.findByTestId('pomace-return-new'))
    const modal = await screen.findByTestId('pomace-return-modal')
    const select = within(modal).getByTestId('pomace-return-partita')
    await waitFor(() => expect([...select.querySelectorAll('option')].map((option) => option.value)).toEqual(['11', '5']))
    fireEvent.change(select, { target: { value: '5' } })
    fireEvent.change(within(modal).getByTestId('pomace-return-kg'), { target: { value: '10' } })
    fireEvent.click(within(modal).getByTestId('pomace-return-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ path: '/pomace/customer-returns/', body: { ticket_id: 5, kg: '10' } })
  })

  it('without a partita of the customer says so and records nothing', async () => {
    const calls = server(base({ 'GET /pomace/partite/': { results: [], count: 0 } }))
    wrap(<PomaceTab user={office} />)
    fireEvent.click(await screen.findByTestId('pomace-return-new'))
    const modal = await screen.findByTestId('pomace-return-modal')
    expect(await within(modal).findByTestId('pomace-return-none')).toHaveTextContent('Nessuna partita con la sansa del cliente')
    fireEvent.change(within(modal).getByTestId('pomace-return-kg'), { target: { value: '10' } })
    expect(within(modal).getByTestId('pomace-return-save')).toBeDisabled()
    expect(posts(calls)).toEqual([])
  })

  it('the administrator records the opening balance, with its reason', async () => {
    const calls = server(base({ 'POST /pomace/opening-balance/': [movement({ id: 9, kind: 'opening_balance' }), 201] }))
    wrap(<PomaceTab user={admin} />)
    fireEvent.click(await screen.findByTestId('pomace-opening-new'))
    const modal = await screen.findByTestId('pomace-opening-modal')
    fireEvent.change(within(modal).getByTestId('pomace-opening-kg'), { target: { value: '500' } })
    fireEvent.change(within(modal).getByTestId('pomace-opening-reason'), { target: { value: 'Breve' } })
    expect(within(modal).getByTestId('pomace-opening-save')).toBeDisabled()
    fireEvent.change(within(modal).getByTestId('pomace-opening-reason'), { target: { value: 'Giacenza alla messa in servizio' } })
    fireEvent.change(within(modal).getByTestId('pomace-opening-date'), { target: { value: '2026-11-01' } })
    fireEvent.click(within(modal).getByTestId('pomace-opening-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ path: '/pomace/opening-balance/',
      body: { kg: '500', reason: 'Giacenza alla messa in servizio', occurred_at: '2026-11-01' } })
    expect(await findToast('Giacenza iniziale registrata')).toBeInTheDocument()
  })

  it('issues the DDT of an exit: a past day needs its reason, a carrier its name', async () => {
    const calls = server(base({ 'POST /pomace/movements/7/ddt/': [{ note: { id: 31, label: '5/2026' } }, 201] }))
    wrap(<PomaceTab user={office} />)
    fireEvent.click(await screen.findByTestId('pomace-ddt-7'))
    const modal = await screen.findByTestId('pomace-ddt-form-modal')
    expect(within(modal).getByTestId('pomace-ddt-form-to')).toHaveTextContent('Destinatario: Sansificio Srl')
    fireEvent.change(within(modal).getByTestId('pomace-ddt-form-date'), { target: { value: '2026-01-10' } })
    expect(within(modal).getByTestId('pomace-ddt-form-save')).toBeDisabled()
    fireEvent.change(within(modal).getByTestId('pomace-ddt-form-backdate'), { target: { value: 'Consegna del giorno dimenticata' } })
    fireEvent.change(within(modal).getByTestId('pomace-ddt-form-transport'), { target: { value: 'carrier' } })
    expect(within(modal).getByTestId('pomace-ddt-form-save')).toBeDisabled()
    fireEvent.change(within(modal).getByTestId('pomace-ddt-form-carrier'), { target: { value: 'Trasporti Rossi' } })
    fireEvent.change(within(modal).getByTestId('pomace-ddt-form-packages'), { target: { value: '3' } })
    fireEvent.change(within(modal).getByTestId('pomace-ddt-form-notes'), { target: { value: 'Scarico al piazzale' } })
    fireEvent.click(within(modal).getByTestId('pomace-ddt-form-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ path: '/pomace/movements/7/ddt/', body: {
      issued_on: '2026-01-10', backdate_reason: 'Consegna del giorno dimenticata', transport_by: 'carrier', carrier_name: 'Trasporti Rossi',
      packages_count: 3, notes: 'Scarico al piazzale' } })
    expect(await findToast('DDT 5/2026 emesso')).toBeInTheDocument()
  })

  it('says in words that an exit without a counterparty has no DDT, never the code', async () => {
    const refusal = [{ detail: "Il DDT richiede la controparte dell'uscita.", code: 'movement_without_counterparty' }, 409]
    try {
      for (const [language, text] of [
        ['it', "L'uscita non ha la controparte: il DDT non si emette."],
        ['en', 'The exit has no counterparty: no delivery note can be issued.'],
      ]) {
        await i18n.changeLanguage(language)
        server(base({ 'POST /pomace/movements/7/ddt/': refusal }))
        const view = wrap(<PomaceTab user={office} />)
        fireEvent.click(await screen.findByTestId('pomace-ddt-7'))
        const modal = await screen.findByTestId('pomace-ddt-form-modal')
        fireEvent.click(within(modal).getByTestId('pomace-ddt-form-save'))
        const error = await within(modal).findByTestId('pomace-ddt-form-error')
        expect(error).toHaveTextContent(text)
        expect(error).not.toHaveTextContent('movement_without_counterparty')
        view.unmount()
      }
    } finally {
      await i18n.changeLanguage('it')
    }
  })

  it('prints the DDT of an exit, and says so when the print fails', async () => {
    const pdf = { __raw: { ok: true, status: 200, json: async () => null, blob: async () => new Blob(['%PDF'], { type: 'application/pdf' }),
      headers: new Headers({ 'Content-Type': 'application/pdf' }) } }
    let printed = 0
    const issued = movement({ delivery_note: { id: 31, label: '5/2026', status: 'issued', year: 2026, number: 5 }, ddt_allowed: false })
    const calls = server(base({ 'GET /pomace/movements/': { results: [issued], count: 1 },
      'POST /delivery-notes/31/pdf/': () => {
        printed += 1
        return printed === 1 ? pdf : [{ detail: 'Stampante non raggiungibile' }, 500]
      } }))
    openPdf.mockClear()
    wrap(<PomaceTab user={office} />)
    expect(await screen.findByTestId('pomace-ddt-label-7')).toHaveTextContent('DDT 5/2026')
    fireEvent.click(screen.getByTestId('pomace-ddt-print-7'))
    await waitFor(() => expect(openPdf).toHaveBeenCalledTimes(1))
    expect(openPdf.mock.calls[0][1]).toEqual({ filename: 'ddt-2026-5.pdf' })
    expect(posts(calls).map((call) => call.path)).toEqual(['/delivery-notes/31/pdf/'])
    fireEvent.click(screen.getByTestId('pomace-ddt-print-7'))
    expect(await findToast('Stampante non raggiungibile')).toHaveAttribute('data-toast-color', 'red')
  })
})

describe('the vegetation water tab, its writes', () => {
  const water = (fields = {}) => ({ id: 9, container: { id: 2, code: 'V1' }, kind: 'opening_balance', direction: 1, m3: '5.000', signed_m3: '5.000',
    measured: false, occurred_at: '2026-11-01T10:00:00+01:00', campaign: '2026/27', milling_batch_id: null, ticket: null, counterparty: null,
    eer_code: '', fir_number: '', has_fir: false, carrier_text: '', transport_document: '', pair_id: null, reverses_id: null, reversed_by_id: null,
    reversible: true, reason: 'Giacenza alla messa in servizio', created_by: null, created_at: null, ...fields })
  const base = (extra = {}) => ({ 'GET /vegetation-water/containers/': [container()], 'GET /vegetation-water/movements/': { results: [water()], count: 1 }, ...extra })

  it('a failed load is an error with a retry', async () => {
    let calls = 0
    server({ ...base(), 'GET /vegetation-water/containers/': () => {
      calls += 1
      return calls === 1 ? [{ detail: 'boom' }, 500] : [container()]
    } })
    wrap(<VegetationWaterTab user={office} />)
    expect(await screen.findByTestId('vegwater-load-error')).toHaveTextContent('boom')
    fireEvent.click(screen.getByTestId('vegwater-retry'))
    expect(await screen.findByTestId('vegwater-container-V1')).toBeInTheDocument()
  })

  it('creates a container, the default of the millings', async () => {
    const calls = server(base({ 'POST /vegetation-water/containers/': [container({ id: 3, code: 'V9' }), 201] }))
    wrap(<VegetationWaterTab user={office} />)
    fireEvent.click(await screen.findByTestId('vegwater-container-new'))
    const modal = await screen.findByTestId('vegwater-container-modal')
    fireEvent.change(within(modal).getByTestId('vegwater-container-code'), { target: { value: 'V9' } })
    fireEvent.change(within(modal).getByTestId('vegwater-container-name'), { target: { value: 'Vasca 9' } })
    fireEvent.change(within(modal).getByTestId('vegwater-container-volume_m3'), { target: { value: '12,5' } })
    fireEvent.change(within(modal).getByTestId('vegwater-container-comune_code'), { target: { value: '0720' } })
    expect(within(modal).getByTestId('vegwater-container-save')).toBeDisabled() // six digits
    fireEvent.change(within(modal).getByTestId('vegwater-container-comune_code'), { target: { value: '072006' } })
    fireEvent.click(within(modal).getByTestId('vegwater-container-is_default'))
    fireEvent.click(within(modal).getByTestId('vegwater-container-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ method: 'POST', path: '/vegetation-water/containers/', body: {
      code: 'V9', name: 'Vasca 9', volume_m3: '12.5', comune_code: '072006', location: '', storage_notice_ref: '', storage_notice_date: null,
      is_default: true, is_active: true } })
    expect(await findToast('Contenitore salvato')).toBeInTheDocument()
  })

  it('edits a container in place', async () => {
    const calls = server(base({ 'PATCH /vegetation-water/containers/2/': container({ storage_notice_ref: 'Prot. 7' }) }))
    wrap(<VegetationWaterTab user={office} />)
    fireEvent.click(await screen.findByTestId('vegwater-container-edit-V1'))
    const modal = await screen.findByTestId('vegwater-container-modal')
    expect(within(modal).getByTestId('vegwater-container-code')).toHaveValue('V1')
    fireEvent.change(within(modal).getByTestId('vegwater-container-storage_notice_ref'), { target: { value: 'Prot. 7' } })
    fireEvent.change(within(modal).getByTestId('vegwater-container-storage_notice_date'), { target: { value: '2026-10-01' } })
    fireEvent.click(within(modal).getByTestId('vegwater-container-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ method: 'PATCH', path: '/vegetation-water/containers/2/', body: {
      code: 'V1', name: 'Vasca 1', volume_m3: '50.000', comune_code: '072006', storage_notice_ref: 'Prot. 7', storage_notice_date: '2026-10-01',
      is_default: true, is_active: true } })
  })

  it('a loss needs its reason; the movement goes with the container chosen', async () => {
    const calls = server(base({ 'POST /vegetation-water/movements/': [water({ id: 10, kind: 'loss', warnings: [] }), 201] }))
    wrap(<VegetationWaterTab user={office} />)
    fireEvent.click(await screen.findByTestId('vegwater-movement-new'))
    const modal = await screen.findByTestId('vegwater-movement-modal')
    fireEvent.change(within(modal).getByTestId('vegwater-movement-kind'), { target: { value: 'loss' } })
    fireEvent.change(within(modal).getByTestId('vegwater-movement-m3'), { target: { value: '0,250' } })
    expect(within(modal).getByTestId('vegwater-movement-save')).toBeDisabled()
    fireEvent.change(within(modal).getByTestId('vegwater-movement-reason'), { target: { value: 'Evaporazione della vasca' } })
    fireEvent.click(within(modal).getByTestId('vegwater-movement-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ path: '/vegetation-water/movements/',
      body: { container_id: 2, kind: 'loss', m3: '0.250', reason: 'Evaporazione della vasca' } })
    expect(await findToast('Movimento registrato')).toBeInTheDocument()
  })

  it('transfers between two different containers', async () => {
    const calls = server(base({ 'GET /vegetation-water/containers/': [container(), container({ id: 3, code: 'V2', is_default: false })],
      'POST /vegetation-water/transfers/': [{ warnings: [] }, 201] }))
    wrap(<VegetationWaterTab user={office} />)
    fireEvent.click(await screen.findByTestId('vegwater-transfer-new'))
    const modal = await screen.findByTestId('vegwater-transfer-modal')
    fireEvent.change(within(modal).getByTestId('vegwater-transfer-m3'), { target: { value: '1,5' } })
    fireEvent.change(within(modal).getByTestId('vegwater-transfer-to'), { target: { value: '2' } })
    expect(within(modal).getByTestId('vegwater-transfer-save')).toBeDisabled() // the same container
    fireEvent.change(within(modal).getByTestId('vegwater-transfer-to'), { target: { value: '3' } })
    fireEvent.click(within(modal).getByTestId('vegwater-transfer-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ path: '/vegetation-water/transfers/', body: { from_container_id: 2, to_container_id: 3, m3: '1.5' } })
    expect(await findToast('Travaso registrato')).toBeInTheDocument()
  })

  it('the administrator reverses a movement of the water, the office does not', async () => {
    const calls = server(base({ 'POST /vegetation-water/movements/9/reverse/': [water({ id: 11 }), 201] }))
    const { unmount } = wrap(<VegetationWaterTab user={office} />)
    expect(await screen.findByTestId('vegwater-movement-row-9')).toBeInTheDocument()
    expect(screen.queryByTestId('vegwater-reverse-9')).toBeNull()
    unmount()
    wrap(<VegetationWaterTab user={admin} />)
    fireEvent.click(await screen.findByTestId('vegwater-reverse-9'))
    const modal = await screen.findByTestId('vegwater-reverse-modal')
    fireEvent.change(within(modal).getByTestId('vegwater-reverse-reason'), { target: { value: 'Giacenza iniziale sbagliata' } })
    fireEvent.click(within(modal).getByTestId('vegwater-reverse-confirm'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ path: '/vegetation-water/movements/9/reverse/', body: { reason: 'Giacenza iniziale sbagliata' } })
  })

  // the measure of a milling: who records it reverses it until a SIAN line of the milling is confirmed
  const measure = (fields = {}) => water({ id: 12, kind: 'production', m3: '2.350', signed_m3: '2.350', measured: true, milling_batch_id: 4,
    ticket: { id: 3, queue_number: 12 }, reason: '', milling_sian_confirmed: false, ...fields })

  it('the office reverses the measure of a milling until the SIAN confirms it, the administrator also after', async () => {
    server(base({ 'GET /vegetation-water/movements/': { results: [water(), measure(), measure({ id: 13, milling_batch_id: 5, milling_sian_confirmed: true }),
      measure({ id: 15, milling_batch_id: 6, measured: false, reversible: false })], count: 4 } }))
    const { unmount } = wrap(<VegetationWaterTab user={office} />)
    expect(await screen.findByTestId('vegwater-reverse-12')).toBeInTheDocument()
    expect(screen.getByTestId('vegwater-movement-row-13')).toBeInTheDocument()
    expect(screen.queryByTestId('vegwater-reverse-13')).toBeNull() // confirmed at the SIAN
    expect(screen.queryByTestId('vegwater-reverse-9')).toBeNull() // an opening balance
    expect(screen.queryByTestId('vegwater-reverse-15')).toBeNull() // an estimate is measured, not reversed
    unmount()
    wrap(<VegetationWaterTab user={admin} />)
    expect(await screen.findByTestId('vegwater-reverse-13')).toBeInTheDocument()
    expect(screen.getByTestId('vegwater-reverse-12')).toBeInTheDocument()
    expect(screen.queryByTestId('vegwater-reverse-15')).toBeNull()
  })

  it('after the reversal of its measure the milling is offered again to be measured', async () => {
    let reversed = false
    const milling = { batch_id: 4, ticket_id: 3, queue_number: 12, customer_number: 'C0012', started_at: '2026-11-20T08:00:00+01:00',
      completed_at: '2026-11-20T10:00:00+01:00' }
    const calls = server(base({
      'GET /vegetation-water/movements/': () => ({ results: reversed
        ? [water({ id: 14, kind: 'reversal', reverses_id: 12, reversible: false }), measure({ reversed_by_id: 14, reversible: false })]
        : [measure()], count: reversed ? 2 : 1 }),
      'POST /vegetation-water/movements/12/reverse/': () => {
        reversed = true
        return [water({ id: 14, kind: 'reversal', reverses_id: 12, reversible: false }), 201]
      },
      // ?without_water_production=1: the server lists the milling again once its measure is reversed
      'GET /quality/millings/': () => ({ count: reversed ? 1 : 0, results: reversed ? [milling] : [] }),
    }))
    wrap(<VegetationWaterTab user={office} />)
    // the millings the form offers, once read (each opening reads them)
    const millingOptions = async () => {
      const reads = calls.filter((call) => call.path === '/quality/millings/').length
      fireEvent.click(screen.getByTestId('vegwater-movement-new'))
      const modal = await screen.findByTestId('vegwater-movement-modal')
      fireEvent.change(within(modal).getByTestId('vegwater-movement-kind'), { target: { value: 'production' } })
      const select = await within(modal).findByTestId('vegwater-movement-milling')
      await waitFor(() => expect(calls.filter((call) => call.path === '/quality/millings/')).toHaveLength(reads + 1))
      await act(async () => {})
      const values = [...select.querySelectorAll('option')].map((option) => option.value)
      fireEvent.click(within(modal).getByTestId('vegwater-movement-cancel'))
      await waitFor(() => expect(screen.queryByTestId('vegwater-movement-modal')).toBeNull())
      return values
    }
    await screen.findByTestId('vegwater-reverse-12')
    expect(await millingOptions()).toEqual([''])
    fireEvent.click(screen.getByTestId('vegwater-reverse-12'))
    const modal = await screen.findByTestId('vegwater-reverse-modal')
    fireEvent.change(within(modal).getByTestId('vegwater-reverse-reason'), { target: { value: 'Misura letta sulla vasca sbagliata' } })
    fireEvent.click(within(modal).getByTestId('vegwater-reverse-confirm'))
    await findToast('Movimento stornato')
    expect(posts(calls)).toMatchObject([{ path: '/vegetation-water/movements/12/reverse/', body: { reason: 'Misura letta sulla vasca sbagliata' } }])
    // the list reloads: the measure is reversed, no reversal is offered on it again
    expect(await screen.findByTestId('vegwater-movement-row-14')).toBeInTheDocument()
    expect(screen.queryByTestId('vegwater-reverse-12')).toBeNull()
    expect(await millingOptions()).toEqual(['', '4'])
  })

  it('a measure confirmed at the SIAN meanwhile is refused with its own text, and the row loses the reversal', async () => {
    let confirmed = false
    const calls = server(base({
      'GET /vegetation-water/movements/': () => ({ results: [measure({ milling_sian_confirmed: confirmed })], count: 1 }),
      'POST /vegetation-water/movements/12/reverse/': () => {
        confirmed = true
        return [{ detail: 'La molitura è già confermata nel registro SIAN: lo storno spetta a chi può rettificare.', code: 'milling_sian_confirmed',
          movement_id: 12, milling_batch_id: 4 }, 403]
      },
    }))
    wrap(<VegetationWaterTab user={office} />)
    fireEvent.click(await screen.findByTestId('vegwater-reverse-12'))
    const modal = await screen.findByTestId('vegwater-reverse-modal')
    fireEvent.change(within(modal).getByTestId('vegwater-reverse-reason'), { target: { value: 'Misura letta sulla vasca sbagliata' } })
    fireEvent.click(within(modal).getByTestId('vegwater-reverse-confirm'))
    expect(await within(modal).findByText("La molitura è già in un'operazione SIAN confermata: lo storno della misura spetta a un amministratore."))
      .toBeInTheDocument()
    expect(posts(calls)).toHaveLength(1)
    await waitFor(() => expect(screen.queryByTestId('vegwater-reverse-12')).toBeNull())
    expect(screen.getByTestId('vegwater-reverse-modal')).toBeInTheDocument()
  })
})

describe('the spreading tab, its writes', () => {
  const draft = { id: 9, comune_code: '072006', recipient: 'Sindaco di Bari', status: 'draft', sent_on: null, protocol_number: '', form: 'AVS',
    period_from: '2026-12-01', period_to: '2027-03-31', year_from: null, year_to: null, notes: '', planned_m3: { vegetation_water: '10.000', wet_pomace: '0.000' },
    has_report: false, plots: [{ id: 1, parcel_id: 5, material: 'vegetation_water', planned_m3: '10.000' }] }
  const event = { id: 41, spread_on: '2026-11-20', parcel: { id: 5, comune_code: '072006', section: '', sheet: '12', parcel: '345' }, material: 'vegetation_water',
    m3: '10.000', container: { id: 2, code: 'V1' }, notice: { id: 8, protocol_number: 'PG 1' }, voided_at: null }
  const base = (extra = {}) => ({
    'GET /spreading/status/': status(), 'GET /spreading/parcels/': [parcel], 'GET /spreading/notices/': { results: [draft], count: 1 },
    'GET /spreading/events/': { results: [event], count: 1 }, 'GET /vegetation-water/containers/': [container()], 'GET /spreading/ordinances/': [], ...extra,
  })

  it('a failed load is an error with a retry', async () => {
    let calls = 0
    server({ ...base(), 'GET /spreading/status/': () => {
      calls += 1
      return calls === 1 ? [{ detail: 'boom' }, 500] : status()
    } })
    wrap(<SpreadingTab user={office} />)
    expect(await screen.findByTestId('spreading-load-error')).toHaveTextContent('boom')
    fireEvent.click(screen.getByTestId('spreading-retry'))
    expect(await screen.findByTestId('spreading-parcel-5')).toBeInTheDocument()
  })

  it('records a plot with its exclusions', async () => {
    const calls = server(base({ 'POST /spreading/parcels/': [{ ...parcel, id: 6 }, 201] }))
    wrap(<SpreadingTab user={office} />)
    fireEvent.click(await screen.findByTestId('spreading-parcel-new'))
    const flyout = await screen.findByTestId('spreading-parcel-flyout')
    fireEvent.change(within(flyout).getByTestId('spreading-parcel-comune_code'), { target: { value: '072006' } })
    fireEvent.change(within(flyout).getByTestId('spreading-parcel-sheet'), { target: { value: '12' } })
    fireEvent.change(within(flyout).getByTestId('spreading-parcel-parcel'), { target: { value: '346' } })
    fireEvent.change(within(flyout).getByTestId('spreading-parcel-area_ha'), { target: { value: '1,25' } })
    fireEvent.change(within(flyout).getByTestId('spreading-parcel-utilized_area_ha'), { target: { value: '1' } })
    fireEvent.change(within(flyout).getByTestId('spreading-parcel-holder_text'), { target: { value: 'Azienda Verdi' } })
    fireEvent.change(within(flyout).getByTestId('spreading-parcel-tenure'), { target: { value: 'rented' } })
    fireEvent.click(within(flyout).getByTestId('spreading-parcel-excluded_vegetable_crops'))
    fireEvent.change(within(flyout).getByTestId('spreading-parcel-exclusions_checked_on'), { target: { value: '2026-11-01' } })
    fireEvent.click(within(flyout).getByTestId('spreading-parcel-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ method: 'POST', path: '/spreading/parcels/' })
    expect(posts(calls)[0].body).toEqual({
      comune_code: '072006', section: '', sheet: '12', parcel: '346', area_ha: '1.25', utilized_area_ha: '1', holder_id: null, holder_text: 'Azienda Verdi',
      tenure: 'rented', exclusions_checked_on: '2026-11-01', is_active: true, notes: '', excluded_near_water_source: false,
      excluded_near_inhabited_area: false, excluded_vegetable_crops: true, excluded_shallow_groundwater: false, excluded_frozen_or_saturated: false,
    })
    expect(await findToast('Terreno salvato')).toBeInTheDocument()
  })

  it('a plot of a customer has no holder text, and is edited in place', async () => {
    const calls = server(base({ 'PATCH /spreading/parcels/5/': parcel }))
    wrap(<SpreadingTab user={office} />)
    fireEvent.click(await screen.findByTestId('spreading-parcel-edit-5'))
    const flyout = await screen.findByTestId('spreading-parcel-flyout')
    expect(within(flyout).getByTestId('spreading-parcel-holder_text')).toHaveValue('Azienda Rossi')
    fireEvent.click(within(flyout).getByTestId('spreading-parcel-holder'))
    expect(within(flyout).queryByTestId('spreading-parcel-holder_text')).toBeNull()
    fireEvent.click(within(flyout).getByTestId('spreading-parcel-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ method: 'PATCH', path: '/spreading/parcels/5/', body: { holder_id: 22, sheet: '12', parcel: '345', area_ha: '2.0000' } })
  })

  it('writes a notice to the mayor with its plots', async () => {
    const calls = server(base({ 'POST /spreading/notices/': [{ ...draft, id: 10, warnings: [] }, 201] }))
    wrap(<SpreadingTab user={office} />)
    fireEvent.click(await screen.findByTestId('spreading-subtab-notices'))
    fireEvent.click(screen.getByTestId('spreading-notice-new'))
    const flyout = await screen.findByTestId('spreading-notice-flyout')
    fireEvent.change(within(flyout).getByTestId('spreading-notice-recipient'), { target: { value: 'Sindaco del Comune di Bari' } })
    fireEvent.change(within(flyout).getByTestId('spreading-notice-from'), { target: { value: '2027-01-10' } })
    fireEvent.change(within(flyout).getByTestId('spreading-notice-to'), { target: { value: '2027-01-01' } })
    fireEvent.change(within(flyout).getByTestId('spreading-notice-plot-parcel-0'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('spreading-notice-plot-m3-0'), { target: { value: '80' } })
    expect(within(flyout).getByTestId('spreading-notice-save')).toBeDisabled() // the period ends before it starts
    fireEvent.change(within(flyout).getByTestId('spreading-notice-to'), { target: { value: '2027-03-31' } })
    fireEvent.click(within(flyout).getByTestId('spreading-notice-plot-add'))
    expect(within(flyout).getByTestId('spreading-notice-save')).toBeDisabled() // the second plot is empty
    fireEvent.click(within(flyout).getByTestId('spreading-notice-plot-remove-1'))
    fireEvent.change(within(flyout).getByTestId('spreading-notice-form'), { target: { value: 'AV1' } })
    fireEvent.click(within(flyout).getByTestId('spreading-notice-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ method: 'POST', path: '/spreading/notices/' })
    expect(posts(calls)[0].body).toEqual({ comune_code: '072006', recipient: 'Sindaco del Comune di Bari', period_from: '2027-01-10', period_to: '2027-03-31',
      form: 'AV1', notes: '', plots: [{ parcel_id: 5, material: 'vegetation_water', planned_m3: '80' }] })
    expect(await findToast('Comunicazione salvata')).toBeInTheDocument()
  })

  it('attaches the technical report of a notice as multipart', async () => {
    const calls = server(base({ 'POST /spreading/notices/9/report/': { ...draft, has_report: true } }))
    wrap(<SpreadingTab user={office} />)
    fireEvent.click(await screen.findByTestId('spreading-subtab-notices'))
    fireEvent.click(within(screen.getByTestId('spreading-notice-9')).getByTestId('data-table-row-menu'))
    fireEvent.click(await screen.findByTestId('spreading-notice-report-9'))
    const modal = await screen.findByTestId('spreading-report-modal')
    expect(within(modal).getByTestId('spreading-report-save')).toBeDisabled() // the file first
    fireEvent.change(within(modal).getByTestId('spreading-report-file'), { target: { files: [new File(['%PDF'], 'relazione.pdf', { type: 'application/pdf' })] } })
    fireEvent.change(within(modal).getByTestId('spreading-report-kind'), { target: { value: 'agronomist' } })
    fireEvent.change(within(modal).getByTestId('spreading-report-registration'), { target: { value: 'Albo BA 123' } })
    fireEvent.change(within(modal).getByTestId('spreading-report-date'), { target: { value: '2026-11-10' } })
    fireEvent.click(within(modal).getByTestId('spreading-report-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    const form = posts(calls)[0].body
    expect(form).toBeInstanceOf(FormData)
    expect([form.get('professional_kind'), form.get('professional_registration'), form.get('report_date'), form.get('report_file').name])
      .toEqual(['agronomist', 'Albo BA 123', '2026-11-10', 'relazione.pdf'])
    expect(await findToast('Relazione tecnica allegata')).toBeInTheDocument()
  })

  it('withdraws a notice with its reason', async () => {
    const calls = server(base({ 'POST /spreading/notices/9/withdraw/': { ...draft, status: 'withdrawn' } }))
    wrap(<SpreadingTab user={office} />)
    fireEvent.click(await screen.findByTestId('spreading-subtab-notices'))
    fireEvent.click(within(screen.getByTestId('spreading-notice-9')).getByTestId('data-table-row-menu'))
    fireEvent.click(await screen.findByTestId('spreading-notice-withdraw-9'))
    const modal = await screen.findByTestId('spreading-withdraw-modal')
    fireEvent.change(within(modal).getByTestId('spreading-withdraw-reason'), { target: { value: 'Periodo da rifare' } })
    fireEvent.click(within(modal).getByTestId('spreading-withdraw-confirm'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ path: '/spreading/notices/9/withdraw/', body: { reason: 'Periodo da rifare' } })
    expect(posts(calls)[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(await findToast('Comunicazione ritirata')).toBeInTheDocument()
  })

  it('the administrator voids a spreading; the office does not', async () => {
    const calls = server(base({ 'POST /spreading/events/41/void/': { ...event, voided_at: '2026-11-25T10:00:00+01:00' } }))
    const { unmount } = wrap(<SpreadingTab user={office} />)
    fireEvent.click(await screen.findByTestId('spreading-subtab-events'))
    expect(screen.getByTestId('spreading-event-m3-41')).toHaveTextContent('10,000 m³')
    expect(screen.queryByTestId('spreading-event-void-41')).toBeNull()
    unmount()
    wrap(<SpreadingTab user={admin} />)
    fireEvent.click(await screen.findByTestId('spreading-subtab-events'))
    fireEvent.click(screen.getByTestId('spreading-event-void-41'))
    const modal = await screen.findByTestId('spreading-void-modal')
    fireEvent.change(within(modal).getByTestId('spreading-void-reason'), { target: { value: 'Registrato sul terreno sbagliato' } })
    fireEvent.click(within(modal).getByTestId('spreading-void-confirm'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ path: '/spreading/events/41/void/', body: { reason: 'Registrato sul terreno sbagliato' } })
    expect(await findToast('Spandimento annullato')).toBeInTheDocument()
  })

  it('downloads the register as CSV and opens the PDF of a notice', async () => {
    const saved = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function recordClick() { saved.push(this.download) })
    const { createObjectURL, revokeObjectURL } = URL
    URL.createObjectURL = vi.fn(() => 'blob:spreading')
    URL.revokeObjectURL = vi.fn()
    openPdf.mockClear()
    try {
      const file = (type) => ({ __raw: { ok: true, status: 200, json: async () => null, blob: async () => new Blob(['x'], { type }), headers: new Headers({ 'Content-Type': type }) } })
      const calls = server(base({ 'GET /spreading/events/export/': file('text/csv'), 'POST /spreading/notices/9/pdf/': file('application/pdf') }))
      wrap(<SpreadingTab user={office} />)
      fireEvent.click(await screen.findByTestId('spreading-subtab-events'))
      fireEvent.click(screen.getByTestId('spreading-export'))
      await waitFor(() => expect(saved).toEqual(['registro-spandimenti.csv']))
      fireEvent.click(screen.getByTestId('spreading-subtab-notices'))
      fireEvent.click(screen.getByTestId('spreading-notice-pdf-9'))
      await waitFor(() => expect(openPdf).toHaveBeenCalledTimes(1))
      expect(openPdf.mock.calls[0][1]).toEqual({ filename: 'comunicazione-spandimento-9.pdf' })
      expect(calls.some((call) => call.method === 'GET' && call.path === '/spreading/events/export/')).toBe(true)
    } finally {
      click.mockRestore()
      URL.createObjectURL = createObjectURL
      URL.revokeObjectURL = revokeObjectURL
    }
  })

  it('a failed PDF says so', async () => {
    server(base({ 'POST /spreading/notices/9/pdf/': [{ detail: 'Mancano i dati del frantoio' }, 400] }))
    wrap(<SpreadingTab user={office} />)
    fireEvent.click(await screen.findByTestId('spreading-subtab-notices'))
    fireEvent.click(screen.getByTestId('spreading-notice-pdf-9'))
    expect(await findToast('Mancano i dati del frantoio')).toHaveAttribute('data-toast-color', 'red')
  })
})

describe('the policy panels, their checks', () => {
  const policy = { sian_pomace_percent: '40.00', pomace_ownership_default: 'mill', pomace_value_per_tonne: null, byproduct_unverified_sale: 'confirm',
    updated_at: '2026-11-20T10:00:00+01:00', updated_by_username: 'e2e.admin' }

  it('a percentage over 100 is not saved; a refused value shows on its field', async () => {
    const calls = server({ 'GET /admin-policy/byproducts/': policy,
      'PATCH /admin-policy/byproducts/': [{ detail: 'Regole non valide.', code: 'invalid_policy', errors: { pomace_value_per_tonne: 'Troppo alto.' } }, 400] })
    wrap(<PomacePolicyPanel user={admin} />)
    fireEvent.change(await screen.findByTestId('policy-pomace-sian_pomace_percent'), { target: { value: '120' } })
    expect(screen.getByTestId('policy-pomace-save')).toBeDisabled()
    fireEvent.change(screen.getByTestId('policy-pomace-sian_pomace_percent'), { target: { value: '41,5' } })
    fireEvent.change(screen.getByTestId('policy-pomace-pomace_value_per_tonne'), { target: { value: '9000' } })
    fireEvent.click(screen.getByTestId('policy-pomace-save'))
    expect(await screen.findByTestId('policy-pomace-save-error')).toHaveTextContent('Regole non valide.')
    expect(screen.getByText('Troppo alto.')).toBeInTheDocument()
    expect(posts(calls)[0].body).toEqual({ sian_pomace_percent: '41.5', pomace_ownership_default: 'mill', pomace_value_per_tonne: '9000' })
  })

  it('a failed load of the pomace rules is an error with a retry', async () => {
    let calls = 0
    server({ 'GET /admin-policy/byproducts/': () => {
      calls += 1
      return calls === 1 ? [{ detail: 'boom' }, 500] : policy
    } })
    wrap(<PomacePolicyPanel user={admin} />)
    expect(await screen.findByTestId('policy-pomace-error')).toHaveTextContent('boom')
    fireEvent.click(screen.getByTestId('policy-pomace-retry'))
    expect(await screen.findByTestId('policy-pomace-panel')).toHaveTextContent('Ultima modifica')
  })

  it('the warning days of the stored water go from 1 to 365; the office reads the spreading rules only', async () => {
    const rules = { spreading_region: 'national', av_storage_warning_days: 25, updated_at: null, updated_by_username: null }
    server({ 'GET /admin-policy/spreading/': rules, 'GET /spreading/rule-sets/': [] })
    const { unmount } = wrap(<SpreadingPolicyPanel user={admin} />)
    fireEvent.change(await screen.findByTestId('policy-spreading-av_storage_warning_days'), { target: { value: '0' } })
    expect(screen.getByTestId('policy-spreading-save')).toBeDisabled()
    fireEvent.change(screen.getByTestId('policy-spreading-av_storage_warning_days'), { target: { value: '20' } })
    expect(screen.getByTestId('policy-spreading-save')).toBeEnabled()
    unmount()
    wrap(<SpreadingPolicyPanel user={office} />)
    expect(await screen.findByTestId('policy-spreading-read-only')).toBeInTheDocument()
    expect(screen.getByTestId('policy-spreading-spreading_region')).toBeDisabled()
    expect(screen.queryByTestId('policy-spreading-save')).toBeNull()
  })

  it('a failed load of the spreading rules is an error with a retry', async () => {
    let calls = 0
    server({ 'GET /admin-policy/spreading/': () => {
      calls += 1
      return calls === 1 ? [{ detail: 'boom' }, 500] : { spreading_region: '', av_storage_warning_days: 25, updated_at: null, updated_by_username: null }
    }, 'GET /spreading/rule-sets/': [] })
    wrap(<SpreadingPolicyPanel user={admin} />)
    expect(await screen.findByTestId('policy-spreading-error')).toHaveTextContent('boom')
    fireEvent.click(screen.getByTestId('policy-spreading-retry'))
    expect(await screen.findByTestId('policy-spreading-panel')).toBeInTheDocument()
  })
})

describe('the forms that read before they write', () => {
  const base = (extra = {}) => ({ 'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [], count: 0 }, ...extra })

  it('a failed read of the partite is an error, never "no partita of the customer"', async () => {
    const calls = server(base({ 'GET /pomace/partite/': [{ detail: 'Partite non disponibili' }, 500] }))
    wrap(<PomaceTab user={office} />)
    fireEvent.click(await screen.findByTestId('pomace-return-new'))
    const modal = await screen.findByTestId('pomace-return-modal')
    expect(await within(modal).findByTestId('pomace-return-load-error')).toHaveTextContent('Partite non disponibili')
    expect(within(modal).queryByTestId('pomace-return-none')).toBeNull()
    fireEvent.change(within(modal).getByTestId('pomace-return-kg'), { target: { value: '10' } })
    expect(within(modal).getByTestId('pomace-return-save')).toBeDisabled()
    expect(posts(calls)).toEqual([])
  })

  it('a failed read of the book stock says so instead of waiting for ever; the count can still be recorded', async () => {
    const calls = server(base({ 'GET /pomace/inventories/preview/': [{ detail: 'boom' }, 500], 'POST /pomace/inventories/': [{ id: 2 }, 201] }))
    wrap(<PomaceTab user={office} />)
    fireEvent.click(await screen.findByTestId('pomace-inventory-new'))
    const modal = await screen.findByTestId('pomace-inventory-modal')
    expect(await within(modal).findByText('Giacenza teorica non disponibile: la differenza la calcola il server.')).toBeInTheDocument()
    expect(within(modal).getByTestId('pomace-inventory-book')).not.toHaveTextContent('…')
    fireEvent.change(within(modal).getByTestId('pomace-inventory-physical'), { target: { value: '4700' } })
    fireEvent.click(within(modal).getByTestId('pomace-inventory-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
  })
})

// Saves the a[download] clicks of lib/download.js in `saved` while `fn` runs.
async function withDownloads(fn) {
  const saved = []
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function recordClick() { saved.push(this.download) })
  const { createObjectURL, revokeObjectURL } = URL
  URL.createObjectURL = vi.fn(() => 'blob:pomace')
  URL.revokeObjectURL = vi.fn()
  try {
    await fn(saved)
  } finally {
    click.mockRestore()
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = revokeObjectURL
  }
}
const archived = (name) => ({ __raw: { ok: true, status: 200, json: async () => null, blob: async () => new Blob(['%PDF'], { type: 'application/pdf' }),
  headers: new Headers({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name}"` }) } })

describe('the files uploaded with the pomace, the water and the notices', () => {
  it('downloads the FIR of a waste exit and the report of an inventory, to disk', async () => {
    const waste = movement({ destination: 'waste', code: null, fir_number: 'FIR 1', eer_code: '020301', has_fir: true, ddt_allowed: false, counterparty: null })
    const calls = server({ 'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [waste], count: 1 },
      'GET /pomace/inventories/': { results: [inventory({ has_report: true })], count: 1 },
      'GET /pomace/movements/7/fir/': archived('fir-020301.pdf'), 'GET /pomace/inventories/1/report/': archived('verbale.pdf') })
    await withDownloads(async (saved) => {
      wrap(<PomaceTab user={office} />)
      fireEvent.click(await screen.findByTestId('pomace-fir-download-7'))
      await waitFor(() => expect(saved).toEqual(['fir-020301.pdf']))
      fireEvent.click(screen.getByTestId('pomace-inventory-report-download-1'))
      await waitFor(() => expect(saved).toEqual(['fir-020301.pdf', 'verbale.pdf']))
    })
    expect(calls.filter((call) => /\/(fir|report)\/$/.test(call.path)).map((call) => `${call.method} ${call.path}`))
      .toEqual(['GET /pomace/movements/7/fir/', 'GET /pomace/inventories/1/report/'])
  })

  it('offers no download without a file, and says so when the download fails', async () => {
    const waste = movement({ destination: 'waste', code: null, fir_number: 'FIR 1', eer_code: '020301', has_fir: true, ddt_allowed: false })
    server({ 'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [waste, movement({ id: 8 })], count: 2 },
      'GET /pomace/inventories/': { results: [inventory()], count: 1 }, 'GET /pomace/movements/7/fir/': [{ detail: 'File non trovato.', code: 'not_found' }, 404] })
    wrap(<PomaceTab user={office} />)
    expect(await screen.findByTestId('pomace-movement-row-8')).toBeInTheDocument()
    expect(screen.queryByTestId('pomace-fir-download-8')).toBeNull()
    expect(screen.queryByTestId('pomace-inventory-report-download-1')).toBeNull()
    fireEvent.click(screen.getByTestId('pomace-fir-download-7'))
    expect(await findToast('Non trovato.')).toHaveAttribute('data-toast-color', 'red')
  })

  it('downloads the FIR of a waste exit of the water and the technical report of a notice', async () => {
    const exit = { id: 12, container: { id: 2, code: 'V1' }, kind: 'waste_exit', direction: -1, m3: '4.000', signed_m3: '-4.000', measured: false,
      occurred_at: '2026-11-25T10:00:00+01:00', campaign: '2026/27', milling_batch_id: null, ticket: null, counterparty: null, eer_code: '020399',
      fir_number: 'FIR-AV-1', has_fir: true, carrier_text: '', transport_document: '', pair_id: null, reverses_id: null, reversed_by_id: null,
      reversible: false, reason: '', created_by: null, created_at: null }
    const sent = { id: 8, comune_code: '072006', status: 'sent', sent_on: '2026-11-01', protocol_number: 'PG 1', form: 'AVS', period_from: '2026-12-01',
      period_to: '2027-03-31', planned_m3: { vegetation_water: '100.000', wet_pomace: '0.000' }, has_report: true, plots: [] }
    const calls = server({
      'GET /vegetation-water/containers/': [container()], 'GET /vegetation-water/movements/': { results: [exit], count: 1 },
      'GET /vegetation-water/movements/12/fir/': archived('fir-acque.pdf'),
      'GET /spreading/status/': status(), 'GET /spreading/parcels/': [parcel], 'GET /spreading/notices/': { results: [sent], count: 1 },
      'GET /spreading/events/': { results: [], count: 0 }, 'GET /spreading/ordinances/': [], 'GET /spreading/notices/8/report/': archived('relazione.pdf'),
    })
    await withDownloads(async (saved) => {
      const { unmount } = wrap(<VegetationWaterTab user={office} />)
      fireEvent.click(await screen.findByTestId('vegwater-fir-download-12'))
      await waitFor(() => expect(saved).toEqual(['fir-acque.pdf']))
      unmount()
      wrap(<SpreadingTab user={office} />)
      fireEvent.click(await screen.findByTestId('spreading-subtab-notices'))
      fireEvent.click(screen.getByTestId('spreading-notice-report-download-8'))
      await waitFor(() => expect(saved).toEqual(['fir-acque.pdf', 'relazione.pdf']))
    })
    expect(calls.filter((call) => /\/(fir|report)\/$/.test(call.path)).map((call) => call.path))
      .toEqual(['/vegetation-water/movements/12/fir/', '/spreading/notices/8/report/'])
  })
})

describe('who keeps the pomace of a partita', () => {
  const partita = (fields = {}) => ({ ticket_id: 11, queue_number: 12, campaign: '2026/27', status: 'completed',
    customer: { id: 22, customer_number: 'C0012', full_name: 'Mario Bianchi' }, olives_kg: '1000.00', customer_keeps_pomace: null, customer_keeps: false,
    production_kg: '400.00', returned_kg: '0.00', kinds: {}, warnings: [], ...fields })
  const base = (extra = {}) => ({ 'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [], count: 0 },
    'GET /pomace/partite/': { results: [partita(), partita({ ticket_id: 13, queue_number: 14, customer: null })], count: 2 }, ...extra })

  it('lists the partite of the campaign with their owner, and gives one to the customer', async () => {
    let reads = 0
    const calls = server(base({
      'GET /pomace/partite/': () => {
        reads += 1
        return { results: reads === 1 ? [partita()] : [partita({ customer_keeps_pomace: true, customer_keeps: true })], count: 1 }
      },
      'PATCH /pomace/partite/11/': partita({ customer_keeps_pomace: true, customer_keeps: true }),
    }))
    wrap(<PomaceTab user={office} />)
    const row = await screen.findByTestId('pomace-partita-row-11')
    expect(row).toHaveTextContent('Partita 12')
    expect(row).toHaveTextContent('C0012 · Mario Bianchi')
    expect(row).toHaveTextContent('400 kg')
    expect(within(row).getByTestId('pomace-partita-owner-11')).toHaveTextContent('Frantoio · come da regola')
    expect(calls.some((call) => call.url.endsWith('/pomace/partite/?page=1&page_size=25'))).toBe(true)
    fireEvent.click(within(row).getByTestId('pomace-partita-owner-edit-11'))
    const modal = await screen.findByTestId('pomace-partita-owner-modal')
    expect(within(screen.getByTestId('pomace-partita-owner-choice-policy')).getByRole('radio')).toBeChecked()
    expect(modal).toHaveTextContent('Come la regola (Frantoio)')
    fireEvent.click(within(screen.getByTestId('pomace-partita-owner-choice-customer')).getByRole('radio'))
    fireEvent.click(within(modal).getByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ method: 'PATCH', path: '/pomace/partite/11/', body: { customer_keeps_pomace: true } })
    expect(posts(calls)[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(await findToast('Sansa della partita 12 aggiornata')).toHaveAttribute('data-toast-color', 'green')
    await waitFor(() => expect(within(screen.getByTestId('pomace-partita-row-11')).getByTestId('pomace-partita-owner-11')).toHaveTextContent('Cliente'))
  })

  it('the rule again is sent as null; a refusal stays in the dialog; an own partita has no choice', async () => {
    const calls = server(base({
      'GET /pomace/partite/': { results: [partita({ customer_keeps_pomace: true, customer_keeps: true }), partita({ ticket_id: 13, queue_number: 14, customer: null })], count: 2 },
      'PATCH /pomace/partite/11/': [{ detail: 'x', code: 'pomace_already_moved', ticket_id: 11 }, 409],
    }))
    wrap(<PomaceTab user={office} />)
    expect(within(await screen.findByTestId('pomace-partita-row-13')).queryByTestId('pomace-partita-owner-edit-13')).toBeNull()
    fireEvent.click(screen.getByTestId('pomace-partita-owner-edit-11'))
    const modal = await screen.findByTestId('pomace-partita-owner-modal')
    fireEvent.click(within(screen.getByTestId('pomace-partita-owner-choice-policy')).getByRole('radio'))
    fireEvent.click(within(modal).getByTestId('confirmModalConfirmButton'))
    expect(await within(modal).findByTestId('pomace-partita-owner-modal-error')).toHaveTextContent('Il cliente ha già ritirato la sansa della partita.')
    expect(posts(calls)[0]).toMatchObject({ path: '/pomace/partite/11/', body: { customer_keeps_pomace: null } })
  })

  it('pages the partite on the server, so an older partita shows its warning and changes owner', async () => {
    const newest = Array.from({ length: 25 }, (_, index) => partita({ ticket_id: 100 + index, queue_number: 200 - index }))
    const older = partita({ ticket_id: 5, queue_number: 6,
      warnings: [{ code: 'pomace_value_over_5pct', severity: 'info', ticket_id: 5, pomace_value: '40.00', cash_amount: '600.00' }] })
    const calls = server(base({
      'GET /pomace/partite/': ({ url }) => (new URL(url, 'http://localhost').searchParams.get('page') === '2'
        ? { count: 26, next: null, previous: 'http://localhost/api/v1/pomace/partite/?page_size=25', results: [older] }
        : { count: 26, next: 'http://localhost/api/v1/pomace/partite/?page=2&page_size=25', previous: null, results: newest }),
      'PATCH /pomace/partite/5/': partita({ ticket_id: 5, queue_number: 6, customer_keeps_pomace: true, customer_keeps: true }),
    }))
    wrap(<PomaceTab user={office} />)
    const table = await screen.findByTestId('pomace-partite')
    await within(table).findByTestId('pomace-partita-row-100')
    fireEvent.click(within(table).getByTestId('data-table-page-2'))
    const row = await within(table).findByTestId('pomace-partita-row-5')
    expect(within(row).getByTestId('pomace-partita-value-5')).toHaveAccessibleName(/oltre il 5% /)
    fireEvent.click(within(row).getByTestId('pomace-partita-owner-edit-5'))
    const modal = await screen.findByTestId('pomace-partita-owner-modal')
    fireEvent.click(within(screen.getByTestId('pomace-partita-owner-choice-customer')).getByRole('radio'))
    fireEvent.click(within(modal).getByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ method: 'PATCH', path: '/pomace/partite/5/', body: { customer_keeps_pomace: true } })
    // the reload after the change stays on the page of the partita
    await waitFor(() => expect(calls.filter((call) => call.path === '/pomace/partite/').at(-1).url).toContain('page=2'))
  })

  it('searches the partite on the server by queue or customer number, from the first page', async () => {
    const calls = server(base({ 'GET /pomace/partite/': ({ url }) => (new URL(url, 'http://localhost').searchParams.get('search') === 'C0012'
      ? { results: [partita()], count: 1 }
      : { results: [partita(), partita({ ticket_id: 13, queue_number: 14, customer: null })], count: 2 }) }))
    wrap(<PomaceTab user={office} />)
    const table = await screen.findByTestId('pomace-partite')
    await within(table).findByTestId('pomace-partita-row-13')
    fireEvent.change(within(table).getByTestId('pomace-partite-search'), { target: { value: ' C0012 ' } })
    await waitFor(() => expect(within(table).queryByTestId('pomace-partita-row-13')).toBeNull())
    expect(calls.filter((call) => call.path === '/pomace/partite/').at(-1).url).toMatch(/\/pomace\/partite\/\?search=C0012&page=1&page_size=25$/)
  })

  it('a failed page change keeps the rows and says it; a page gone past the last reads the first', async () => {
    const newest = Array.from({ length: 25 }, (_, index) => partita({ ticket_id: 100 + index, queue_number: 200 - index }))
    const first = { count: 26, next: 'http://localhost/api/v1/pomace/partite/?page=2&page_size=25', previous: null, results: newest }
    let second = [{ detail: 'boom' }, 500]
    const calls = server(base({ 'GET /pomace/partite/': ({ url }) => (new URL(url, 'http://localhost').searchParams.get('page') === '2' ? second : first) }))
    wrap(<PomaceTab user={office} />)
    const table = await screen.findByTestId('pomace-partite')
    await within(table).findByTestId('pomace-partita-row-100')
    fireEvent.click(within(table).getByTestId('data-table-page-2'))
    expect(await within(table).findByTestId('data-table-error')).toHaveTextContent('boom')
    // the page asked is gone (a partita deleted meanwhile): the first page, and the pager follows
    second = [{ detail: 'Pagina non valida.' }, 404]
    fireEvent.click(within(table).getByTestId('data-table-retry'))
    await waitFor(() => expect(within(table).queryByTestId('data-table-error')).toBeNull())
    expect(within(table).getByTestId('pomace-partita-row-100')).toBeInTheDocument()
    await waitFor(() => expect(calls.filter((call) => call.path === '/pomace/partite/').at(-1).url).toContain('page=1'))
    await waitFor(() => expect(within(table).getByTestId('data-table-page-1')).toHaveAttribute('aria-current', 'page'))
  })

  it('a failed read of the partite is an error with a retry, and the register still loads', async () => {
    let reads = 0
    server(base({ 'GET /pomace/partite/': () => {
      reads += 1
      return reads === 1 ? [{ detail: 'boom' }, 500] : { results: [partita()], count: 1 }
    } }))
    wrap(<PomaceTab user={office} />)
    expect(await screen.findByTestId('pomace-partite-error')).toHaveTextContent('boom')
    expect(screen.getByTestId('pomace-summary')).toBeInTheDocument() // the register itself loaded
    fireEvent.click(screen.getByTestId('pomace-partite-retry'))
    expect(await screen.findByTestId('pomace-partita-row-11')).toBeInTheDocument()
  })
})

describe('the opening balance of the water', () => {
  it('is offered to stock.adjust only, as the pomace opening', async () => {
    const kinds = () => [...screen.getByTestId('vegwater-movement-kind').querySelectorAll('option')].map((option) => option.value)
    server({ 'GET /vegetation-water/containers/': [container()], 'GET /vegetation-water/movements/': { results: [], count: 0 } })
    const { unmount } = wrap(<VegetationWaterTab user={office} />)
    fireEvent.click(await screen.findByTestId('vegwater-movement-new'))
    await screen.findByTestId('vegwater-movement-modal')
    expect(kinds()).toEqual(['waste_exit', 'production', 'loss'])
    unmount()
    wrap(<VegetationWaterTab user={admin} />)
    fireEvent.click(await screen.findByTestId('vegwater-movement-new'))
    await screen.findByTestId('vegwater-movement-modal')
    expect(kinds()).toEqual(['waste_exit', 'production', 'loss', 'opening_balance'])
  })
})

describe('the millings completed without their pomace', () => {
  const batch = { milling_batch_id: 31, ticket_id: 11, queue_number: 12, completed_at: '2026-11-20T10:00:00+01:00', olives_kg: '1000.00', theoretical_kg: '400.00' }
  const base = (extra = {}) => ({ 'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [], count: 0 },
    'GET /pomace/missing-productions/': { count: 1, next: null, previous: null, results: [batch] }, ...extra })

  it('the administrator records the pomace of one, with a reason', async () => {
    let reads = 0
    const calls = server(base({
      'GET /pomace/missing-productions/': () => {
        reads += 1
        return { count: reads === 1 ? 1 : 0, results: reads === 1 ? [batch] : [] }
      },
      'POST /pomace/missing-productions/': [movement({ id: 40, kind: 'theoretical_production' }), 201],
    }))
    wrap(<PomaceTab user={admin} />)
    const section = await screen.findByTestId('pomace-missing')
    expect(section).toHaveTextContent('1 molitura senza la sua sansa')
    const row = within(section).getByTestId('pomace-missing-row-31')
    expect(row).toHaveTextContent('Partita 12')
    expect(row).toHaveTextContent('1000 kg')
    expect(row).toHaveTextContent('400 kg')
    fireEvent.click(within(row).getByTestId('pomace-missing-record-31'))
    const modal = await screen.findByTestId('pomace-missing-record-modal')
    fireEvent.change(within(modal).getByTestId('pomace-missing-record-reason'), { target: { value: 'Percentuale indicata oggi' } })
    fireEvent.click(within(modal).getByTestId('pomace-missing-record-confirm'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ path: '/pomace/missing-productions/', body: { milling_batch_id: 31, reason: 'Percentuale indicata oggi' } })
    expect(posts(calls)[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(await findToast('Sansa della partita 12 registrata')).toHaveAttribute('data-toast-color', 'green')
    await waitFor(() => expect(screen.queryByTestId('pomace-missing')).toBeNull())
  })

  it('says the milling is of another campaign, naming both', async () => {
    server(base({ 'POST /pomace/missing-productions/': [{ detail: 'x', code: 'milling_other_campaign', milling_batch_id: 31,
      campaign: '2025/26', current_campaign: '2026/27' }, 409] }))
    wrap(<PomaceTab user={admin} />)
    fireEvent.click(await screen.findByTestId('pomace-missing-record-31'))
    const modal = await screen.findByTestId('pomace-missing-record-modal')
    fireEvent.change(within(modal).getByTestId('pomace-missing-record-reason'), { target: { value: 'Percentuale indicata oggi' } })
    fireEvent.click(within(modal).getByTestId('pomace-missing-record-confirm'))
    expect(await within(modal).findByTestId('pomace-missing-record-error'))
      .toHaveTextContent('La molitura è della campagna 2025/26: la sansa si registra solo per le moliture della campagna 2026/27.')
  })

  it('a refusal stays in the dialog; without the percentage nothing is recorded; the office only reads', async () => {
    const calls = server(base({ 'POST /pomace/missing-productions/': [{ detail: 'x', code: 'production_exists', milling_batch_id: 31 }, 409] }))
    const { unmount } = wrap(<PomaceTab user={admin} />)
    fireEvent.click(await screen.findByTestId('pomace-missing-record-31'))
    const modal = await screen.findByTestId('pomace-missing-record-modal')
    fireEvent.change(within(modal).getByTestId('pomace-missing-record-reason'), { target: { value: 'Percentuale indicata oggi' } })
    fireEvent.click(within(modal).getByTestId('pomace-missing-record-confirm'))
    expect(await within(modal).findByTestId('pomace-missing-record-error')).toHaveTextContent('La molitura ha già la sua sansa.')
    unmount()
    server(base({ 'GET /pomace/summary/': summary({ percent_configured: false, sian_pomace_percent: null }) }))
    const second = wrap(<PomaceTab user={admin} />)
    expect(await screen.findByTestId('pomace-missing-record-31')).toBeDisabled()
    second.unmount()
    server(base())
    wrap(<PomaceTab user={office} />)
    const section = await screen.findByTestId('pomace-missing')
    expect(section).toHaveTextContent('la loro sansa la registra un amministratore')
    expect(within(section).queryByTestId('pomace-missing-record-31')).toBeNull()
    expect(posts(calls)).toHaveLength(1)
  })

  it('shows nothing when every milling has its pomace, and an error when the list cannot be read', async () => {
    server(base({ 'GET /pomace/missing-productions/': { count: 0, results: [] } }))
    const { unmount } = wrap(<PomaceTab user={admin} />)
    expect(await screen.findByTestId('pomace-summary')).toBeInTheDocument()
    expect(screen.queryByTestId('pomace-missing')).toBeNull()
    unmount()
    server(base({ 'GET /pomace/missing-productions/': [{ detail: 'boom' }, 500] }))
    wrap(<PomaceTab user={admin} />)
    expect(await screen.findByTestId('pomace-missing-error')).toHaveTextContent('boom')
  })
})

describe('the value of the pomace left to the mill', () => {
  it('marks the partita whose pomace is worth more than 5% of the price', async () => {
    const partita = (fields) => ({ ticket_id: 11, queue_number: 12, campaign: '2026/27', status: 'completed', customer: { id: 22, customer_number: 'C0012', full_name: 'Mario' },
      olives_kg: '1000.00', customer_keeps_pomace: null, customer_keeps: false, production_kg: '400.00', returned_kg: '0.00', kinds: {}, warnings: [], ...fields })
    server({ 'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [], count: 0 }, 'GET /pomace/partite/': { count: 2, results: [
      partita({ warnings: [{ code: 'pomace_value_over_5pct', severity: 'info', ticket_id: 11, pomace_value: '40.00', cash_amount: '600.00' }] }),
      partita({ ticket_id: 13, queue_number: 14 }),
    ] } })
    wrap(<PomaceTab user={office} />)
    const mark = await screen.findByTestId('pomace-partita-value-11')
    expect(mark).toHaveAccessibleName(/Sansa lasciata al frantoio per 40,00\s€: oltre il 5% del corrispettivo \(600,00\s€\)\./)
    expect(screen.queryByTestId('pomace-partita-value-13')).toBeNull()
  })
})

describe('a spreading of wet pomace and its exit', () => {
  const sent = { id: 8, comune_code: '072006', status: 'sent', sent_on: '2026-11-01', protocol_number: 'PG 1', form: 'AVS', period_from: '2026-12-01',
    period_to: '2027-03-31', year_from: null, year_to: null, planned_m3: { vegetation_water: '0.000', wet_pomace: '50.000' }, has_report: true,
    plots: [{ id: 1, parcel_id: 5, material: 'wet_pomace', planned_m3: '50.000' }] }
  const routes = (extra = {}) => ({
    'GET /spreading/status/': status({ limits: { vegetation_water: '80.000', wet_pomace: '50.000' } }), 'GET /spreading/parcels/': [parcel],
    'GET /spreading/notices/': { results: [sent], count: 1 }, 'GET /spreading/events/': { results: [], count: 0 },
    'GET /vegetation-water/containers/': [container()], 'GET /spreading/ordinances/': [],
    // ?spreadable=1: the server's exits to the land, not reversed, in no live spreading
    'GET /pomace/movements/': { count: 2, results: [
      movement({ id: 21, destination: 'own_reuse', code: 'G9', counterparty: null, kg: '300.00', occurred_at: '2026-11-24T10:00:00+01:00' }),
      movement({ id: 25, destination: 'spreading_third_party', kg: '120.00' }),
    ] },
    'POST /spreading/events/': [{ id: 50, warnings: [] }, 201], ...extra,
  })
  const declare = (modal) => {
    fireEvent.click(within(modal).getByTestId('spreading-event-declared_no_vegetable_crops'))
    fireEvent.click(within(modal).getByTestId('spreading-event-declared_soil_suitable'))
  }

  it('links the spreading to an exit of the pomace register still free', async () => {
    const calls = server(routes())
    wrap(<SpreadingTab user={office} />)
    fireEvent.click(await screen.findByTestId('spreading-subtab-events'))
    fireEvent.click(screen.getByTestId('spreading-event-new'))
    const modal = await screen.findByTestId('spreading-event-modal')
    expect(within(modal).queryByTestId('spreading-event-pomace-exit')).toBeNull() // the water's form
    fireEvent.change(within(modal).getByTestId('spreading-event-material'), { target: { value: 'wet_pomace' } })
    const exit = await within(modal).findByTestId('spreading-event-pomace-exit')
    await waitFor(() => expect([...exit.querySelectorAll('option')].map((option) => option.value)).toEqual(['', '21', '25']))
    expect(exit).toHaveTextContent('300 kg · Reimpiego nell\'impresa')
    expect(calls.some((call) => call.url.endsWith('/pomace/movements/?spreadable=1&page_size=100'))).toBe(true)
    expect(within(modal).queryByTestId('spreading-event-container')).toBeNull()
    fireEvent.change(exit, { target: { value: '21' } })
    fireEvent.change(within(modal).getByTestId('spreading-event-m3'), { target: { value: '5' } })
    declare(modal)
    fireEvent.click(within(modal).getByTestId('spreading-event-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0].body).toMatchObject({ material: 'wet_pomace', m3: '5', pomace_movement_id: 21 })
    expect(posts(calls)[0].body.container_id).toBeUndefined()
  })

  it('a water spreading says what no container means and sends no exit', async () => {
    const calls = server(routes())
    wrap(<SpreadingTab user={office} />)
    fireEvent.click(await screen.findByTestId('spreading-subtab-events'))
    fireEvent.click(screen.getByTestId('spreading-event-new'))
    const modal = await screen.findByTestId('spreading-event-modal')
    const choice = within(modal).getByTestId('spreading-event-container')
    expect(choice.querySelector('option[value=""]')).toHaveTextContent('Nessun contenitore: non scarica le acque da una vasca')
    fireEvent.change(choice, { target: { value: '' } })
    fireEvent.change(within(modal).getByTestId('spreading-event-m3'), { target: { value: '5' } })
    declare(modal)
    fireEvent.click(within(modal).getByTestId('spreading-event-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0].body).toMatchObject({ material: 'vegetation_water', m3: '5' })
    expect(posts(calls)[0].body.container_id).toBeUndefined()
    expect(posts(calls)[0].body.pomace_movement_id).toBeUndefined()
    expect(calls.some((call) => call.path === '/pomace/movements/')).toBe(false)
  })
})

describe('the measure of a milling without an estimate', () => {
  it('records the water measured for a milling chosen in the form, dated by the milling', async () => {
    const calls = server({
      'GET /vegetation-water/containers/': [container()], 'GET /vegetation-water/movements/': { results: [], count: 0 },
      // ?without_water_production=1: the completed millings without their water
      'GET /quality/millings/': { count: 2, results: [
        { batch_id: 4, ticket_id: 11, queue_number: 12, customer_number: 'C0012', started_at: '2026-11-20T08:00:00+01:00', completed_at: '2026-11-20T10:00:00+01:00' },
        { batch_id: 6, ticket_id: 15, queue_number: 16, customer_number: 'C0016', started_at: '2026-11-21T08:00:00+01:00', completed_at: '2026-11-21T10:00:00+01:00' },
      ] },
      'POST /vegetation-water/movements/': [{ id: 60, kind: 'production', measured: true, warnings: [] }, 201],
    })
    wrap(<VegetationWaterTab user={office} />)
    fireEvent.click(await screen.findByTestId('vegwater-movement-new'))
    const modal = await screen.findByTestId('vegwater-movement-modal')
    fireEvent.change(within(modal).getByTestId('vegwater-movement-kind'), { target: { value: 'production' } })
    const milling = await within(modal).findByTestId('vegwater-movement-milling')
    await waitFor(() => expect([...milling.querySelectorAll('option')].map((option) => option.value)).toEqual(['', '4', '6']))
    expect(milling).toHaveTextContent('Partita 12')
    expect(calls.some((call) => call.url.endsWith('/quality/millings/?without_water_production=1&page_size=50'))).toBe(true)
    // the millings listed have no estimate (the server's without_production): none to replace here
    expect(within(modal).getByText("Le moliture completate senza acque registrate; la misura prende la data di fine molitura. Una stima si misura dalla sua riga."))
      .toBeInTheDocument()
    expect(modal).not.toHaveTextContent('sostituisce la stima')
    expect(within(modal).queryByTestId('vegwater-movement-date')).toBeNull()
    fireEvent.change(within(modal).getByTestId('vegwater-movement-m3'), { target: { value: '2,5' } })
    expect(within(modal).getByTestId('vegwater-movement-save')).toBeDisabled() // the milling first
    fireEvent.change(milling, { target: { value: '4' } })
    fireEvent.click(within(modal).getByTestId('vegwater-movement-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0].body).toEqual({ container_id: 2, kind: 'production', m3: '2.5', milling_batch_id: 4 })
  })
})

describe('a new version of the spreading rules', () => {
  const national = { id: 1, region: 'national', name: 'Nazionale L. 574/1996', valid_from: '1996-11-27', valid_to: null, av_traditional_m3_ha: '50.000',
    av_continuous_m3_ha: '80.000', av_mixed_m3_ha: '50.000', wet_pomace_traditional_m3_ha: null, wet_pomace_continuous_m3_ha: null, notice_lead_days: 30,
    storage_max_days: 30, year_mode: 'rolling_365', year_start_month: null, year_start_day: null, source_title: 'L. 574/1996',
    source_url: 'https://www.normattiva.it/l574', verified: false, notes: 'Scelta prudente' }
  const rules = { spreading_region: 'national', av_storage_warning_days: 25, updated_at: null, updated_by_username: null }

  it('the region field names the region, and its list shows names, not codes', async () => {
    server({ 'GET /admin-policy/spreading/': rules, 'GET /spreading/rule-sets/': [national] })
    wrap(<SpreadingPolicyPanel user={admin} />)
    fireEvent.click(await screen.findByTestId('policy-spreading-version-new'))
    const flyout = await screen.findByTestId('policy-spreading-version-flyout')
    const region = within(flyout).getByTestId('policy-spreading-version-region')
    expect(region).toHaveValue('national')
    expect(region).toHaveAccessibleDescription('Nazionale')
    fireEvent.change(region, { target: { value: '' } })
    fireEvent.focus(region)
    const list = await screen.findByRole('listbox')
    expect(within(list).getByRole('option', { name: 'Nazionale' })).toBeInTheDocument()
    expect(within(list).queryByRole('option', { name: 'national' })).toBeNull()
  })

  it('the administrator adds one from the region\'s latest, and the list reloads', async () => {
    // a start in the future: one already past would also ask for a reason
    const startsOn = addDays(millToday(), 180)
    let reads = 0
    const calls = server({
      'GET /admin-policy/spreading/': rules,
      'GET /spreading/rule-sets/': () => {
        reads += 1
        return reads === 1 ? [national] : [{ ...national, id: 2, valid_from: startsOn, av_continuous_m3_ha: '60.000' }, { ...national, valid_to: addDays(startsOn, -1) }]
      },
      'POST /spreading/rule-sets/': [{ ...national, id: 2, valid_from: startsOn, av_continuous_m3_ha: '60.000' }, 201],
    })
    wrap(<SpreadingPolicyPanel user={admin} />)
    fireEvent.click(await screen.findByTestId('policy-spreading-version-new'))
    const flyout = await screen.findByTestId('policy-spreading-version-flyout')
    expect(within(flyout).getByTestId('policy-spreading-version-name')).toHaveValue('Nazionale L. 574/1996')
    expect(within(flyout).getByTestId('policy-spreading-version-av_continuous_m3_ha')).toHaveValue('80,000')
    expect(within(flyout).getByTestId('policy-spreading-version-save')).toBeDisabled() // the day first
    fireEvent.change(within(flyout).getByTestId('policy-spreading-version-valid_from'), { target: { value: startsOn } })
    fireEvent.change(within(flyout).getByTestId('policy-spreading-version-av_continuous_m3_ha'), { target: { value: '60' } })
    expect(within(flyout).queryByTestId('policy-spreading-version-reason')).toBeNull()
    fireEvent.click(within(flyout).getByTestId('policy-spreading-version-save'))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toMatchObject({ method: 'POST', path: '/spreading/rule-sets/' })
    expect(posts(calls)[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(posts(calls)[0].body).toEqual({
      region: 'national', name: 'Nazionale L. 574/1996', valid_from: startsOn, notice_lead_days: 30, storage_max_days: 30,
      av_traditional_m3_ha: '50.000', av_continuous_m3_ha: '60', av_mixed_m3_ha: '50.000', wet_pomace_traditional_m3_ha: null,
      wet_pomace_continuous_m3_ha: null, year_mode: 'rolling_365', source_title: 'L. 574/1996', source_url: 'https://www.normattiva.it/l574', notes: '',
    })
    expect(await findToast(`Regole «Nazionale L. 574/1996» in vigore dal ${formatDate(startsOn)}`)).toHaveAttribute('data-toast-color', 'green')
    await waitFor(() => expect(screen.getByTestId('policy-spreading-rule-sets')).toHaveTextContent(formatDate(startsOn)))
    expect(reads).toBe(2)
  })

  it('a version from a past day needs a reason; a refused field shows under it; the office adds none', async () => {
    const calls = server({
      'GET /admin-policy/spreading/': rules, 'GET /spreading/rule-sets/': [national],
      'POST /spreading/rule-sets/': [{ detail: 'x', code: 'rule_set_not_after_previous', field: 'valid_from', previous_valid_from: '1996-11-27' }, 409],
    })
    const { unmount } = wrap(<SpreadingPolicyPanel user={admin} />)
    fireEvent.click(await screen.findByTestId('policy-spreading-version-new'))
    const flyout = await screen.findByTestId('policy-spreading-version-flyout')
    fireEvent.change(within(flyout).getByTestId('policy-spreading-version-valid_from'), { target: { value: '1990-01-01' } })
    expect(within(flyout).getByTestId('policy-spreading-version-save')).toBeDisabled()
    fireEvent.change(within(flyout).getByTestId('policy-spreading-version-reason'), { target: { value: 'Delibera ritrovata in archivio' } })
    fireEvent.click(within(flyout).getByTestId('policy-spreading-version-save'))
    expect(await within(flyout).findByText('La nuova versione deve iniziare dopo l\'ultima della regione (dal 27/11/96).')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('policy-spreading-version-error')).toBeNull()
    expect(posts(calls)[0].body).toMatchObject({ valid_from: '1990-01-01', reason: 'Delibera ritrovata in archivio' })
    unmount()
    wrap(<SpreadingPolicyPanel user={office} />)
    expect(await screen.findByTestId('policy-spreading-rule-set-national')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-spreading-version-new')).toBeNull()
  })
})
