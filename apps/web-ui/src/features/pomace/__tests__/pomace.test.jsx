import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const toasts = []
vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import ByProductsPage from '../../../pages/ByProductsPage'
import PomaceTab from '../PomaceTab'
import VegetationWaterTab from '../VegetationWaterTab'
import SpreadingTab from '../SpreadingTab'
import SpreadingPolicyPanel from '../SpreadingPolicyPanel'
import PomacePolicyPanel from '../PomacePolicyPanel'
import { parseHa, parseKg, parseM3, subtractKg, writeBody } from '../pomaceApi'

// WG-S (parere-ondata-g.md §2; the orchestrator's decision: pomace, vegetation water and spreading
// are tabs of the by-products page, next to the pit): the three tabs with their reads and writes,
// the refusals by code, the policy panels.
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
  toasts.length = 0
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
    const value = typeof answer === 'function' ? answer({ method, path, body }) : answer
    return Array.isArray(value) && typeof value[1] === 'number' ? json(value[0], value[1]) : json(value)
  }))
  return calls
}

const wrap = (node, url = '/') => render(<EuiProvider colorMode="light"><MemoryRouter initialEntries={[url]}>{node}</MemoryRouter></EuiProvider>)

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

describe('ByProductsPage with the WG-S tabs', { timeout: 20_000 }, () => {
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

describe('PomaceTab', { timeout: 20_000 }, () => {
  it('without the SIAN percentage says so and disables the writes', async () => {
    server({ 'GET /pomace/summary/': summary({ percent_configured: false, sian_pomace_percent: null }), 'GET /pomace/movements/': { results: [], count: 0 } })
    wrap(<PomaceTab user={office} />)
    expect(await screen.findByTestId('pomace-percent-missing')).toBeInTheDocument()
    expect(screen.getByTestId('pomace-exit-new')).toBeDisabled()
    expect(screen.getByTestId('pomace-inventory-new')).toBeDisabled()
    expect(screen.queryByTestId('pomace-opening-new')).toBeNull() // stock.adjust: the administrators
  })

  it('shows the movements with their code and SIAN draft, the DDT action and no reversal for the office', async () => {
    server({ 'GET /pomace/summary/': summary(), 'GET /pomace/movements/': { results: [movement()], count: 1 } })
    wrap(<PomaceTab user={office} />)
    const row = await screen.findByTestId('pomace-movement-row-7')
    expect(within(row).getByTestId('pomace-kind-7')).toHaveTextContent('Uscita · Sansificio o altra ditta italiana')
    expect(within(row).getByTestId('pomace-sian-7')).toHaveTextContent('G3 · bozza')
    expect(within(row).getByTestId('pomace-ddt-7')).toBeInTheDocument()
    expect(within(row).queryByTestId('pomace-reverse-7')).toBeNull()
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
    await waitFor(() => expect(toasts.at(-1).color).toBe('warning'))
    expect(toasts.at(-1).text).toContain('oltre la giacenza teorica')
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
    expect(toasts).toEqual([])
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

describe('VegetationWaterTab', { timeout: 20_000 }, () => {
  it('shows the age of the oldest water and the callout beyond the storage limit', async () => {
    server({ 'GET /vegetation-water/containers/': [container({ age_days: 31, age_state: 'over' })], 'GET /vegetation-water/movements/': { results: [], count: 0 } })
    wrap(<VegetationWaterTab user={office} />)
    expect(await screen.findByTestId('vegwater-age-V1')).toHaveAttribute('data-state', 'over')
    expect(screen.getByTestId('vegwater-over-callout')).toHaveTextContent('V1')
    expect(screen.getByTestId('vegwater-stock-V1')).toHaveTextContent('5,000 m³')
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

describe('SpreadingTab', { timeout: 20_000 }, () => {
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
    expect(await within(modal).findByTestId('spreading-event-error')).toHaveTextContent('almeno 30 giorni prima: si può spandere dal 2026-12-01')
    expect(calls.find((call) => call.method === 'POST').body).toMatchObject({ parcel_id: 5, material: 'vegetation_water', m3: '10', container_id: 2,
      declared_no_vegetable_crops: true, declared_soil_suitable: true })
    expect(screen.getByTestId('spreading-wet-pomace-note')).toHaveTextContent('art. 1 c. 2')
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
    expect(screen.getByTestId('spreading-notice-period-9')).toHaveTextContent('2026-12-01 → 2027-11-30')
    fireEvent.click(screen.getByTestId('spreading-notice-send-9'))
    const modal = await screen.findByTestId('spreading-send-modal')
    expect(within(modal).getByTestId('spreading-send-report-missing')).toHaveTextContent('art. 3')
    expect(within(modal).getByTestId('spreading-send-save')).toBeDisabled()
    fireEvent.click(within(modal).getByTestId('spreading-send-confirm-report'))
    fireEvent.click(within(modal).getByTestId('spreading-send-save'))
    await waitFor(() => expect(calls.find((call) => call.method === 'POST')?.body).toMatchObject({ acknowledge: ['technical_report_missing'] }))
    await waitFor(() => expect(toasts.at(-1).color).toBe('warning'))
    fireEvent.click(screen.getByTestId('spreading-subtab-events'))
    fireEvent.click(screen.getByTestId('spreading-event-new'))
    const event = await screen.findByTestId('spreading-event-modal')
    fireEvent.change(within(event).getByTestId('spreading-event-m3'), { target: { value: '1' } })
    fireEvent.click(within(event).getByTestId('spreading-event-declared_no_vegetable_crops'))
    fireEvent.click(within(event).getByTestId('spreading-event-declared_soil_suitable'))
    fireEvent.click(within(event).getByTestId('spreading-event-save'))
    expect(await within(event).findByTestId('spreading-event-error')).toHaveTextContent("vale per l'anno di spandimento dal 2025-01-10 al 2026-01-09")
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
    expect(screen.getByTestId('spreading-ordinance-3')).toHaveTextContent('2026-11-21 → fino alla revoca')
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

describe('the fix round of the pomace and the water', { timeout: 20_000 }, () => {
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

describe('the policy panels', { timeout: 20_000 }, () => {
  const policy = { sian_pomace_percent: null, pomace_ownership_default: 'mill', pomace_value_per_tonne: null, byproduct_unverified_sale: 'confirm',
    updated_at: null, updated_by_username: null }

  it('the administrator sets the pomace percentage and the owner', async () => {
    const calls = server({ 'GET /admin-policy/byproducts/': policy,
      'PATCH /admin-policy/byproducts/': ({ body }) => ({ ...policy, ...body, sian_pomace_percent: '40.00' }) })
    const onSaved = vi.fn()
    wrap(<PomacePolicyPanel user={admin} onSaved={onSaved} />)
    fireEvent.change(await screen.findByTestId('policy-pomace-sian_pomace_percent'), { target: { value: '40' } })
    expect(screen.getByTestId('policy-pomace-panel')).toHaveTextContent('G o TG è una domanda aperta all\'ICQRF') // S-2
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
