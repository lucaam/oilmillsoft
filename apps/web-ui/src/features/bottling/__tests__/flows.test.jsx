import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const printed = vi.hoisted(() => [])
vi.mock('../../../lib/print', () => ({ openPdf: (blob, options) => printed.push(options) }))

import { millToday } from '../../../lib/format'
import { renderUi } from '../../../test/renderUi'
import DdtFlyout from '../DdtFlyout'
import LabelledModal from '../LabelledModal'
import OrderFlyout from '../OrderFlyout'
import RunFlyout from '../RunFlyout'

// The TL, the DDT and the request's drawer.
const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body, blob: async () => new Blob(['%PDF']) })
const wrap = (ui) => renderUi(ui)
// the toasts on screen (notify), oldest first
const shownToasts = () => [...document.querySelectorAll('[data-toast-color]')].map((node) => ({ color: node.getAttribute('data-toast-color'), text: node.textContent }))
const expectToast = (text, color = 'green') => waitFor(() => expect(shownToasts()).toContainEqual({
  color, text: text instanceof RegExp ? expect.stringMatching(text) : expect.stringContaining(text),
}))
const LAT5 = { id: 1, code: 'LAT5', name: 'Latta 5 L', kind: 'can', capacity_liters: '5.000', for_catering: false, is_active: true, packaged: true }
const BOT1 = { id: 2, code: 'BOT100', name: 'Bottiglia 1 L', kind: 'bottle', capacity_liters: '1.000', for_catering: false, is_active: true, packaged: true }
const POLICY = { bottling_density_min: '0.9000', bottling_density_max: '0.9300', bottling_default_labelled: true, sian_reg_days: 6 }
const TANK = { id: 3, code: 'T001', sian_code: 'S1', name: 'Botte Nord', retired_at: null, owners: [{ customer_id: 7, customer_number: 'C0007', kg: '500.00', liters: '545.85' }] }
const OTHER_TANK = { id: 4, code: 'T002', sian_code: 'S2', name: 'Botte Sud', retired_at: null, owners: [{ customer_id: 8, customer_number: 'C0008', kg: '90.00', liters: '98.25' }] }
const ORDER = {
  id: 41, status: 'open', customer: { id: 7, customer_number: 'C0007', full_name: 'Mario Rossi' }, campaign: { id: 5, label: '2026/27' },
  preferred_tank: null, requested_at: '2026-11-25T09:00:00+01:00', notes: '', cancel_reason: '', can_edit_lines: true,
  lines: [{ id: 1, format: LAT5, quantity: 30, liters: '150.00' }], expected_liters: '150.00', bottled_liters: '0.00', returned_liters: '0.00',
  residual_liters: '0.00', runs: [],
}
const RUN = {
  id: 9, order_id: 41, customer: { id: 7, customer_number: 'C0007' }, tank: { id: 3, code: 'T001', sian_code: 'S1' }, lot_code: 'L26-0007',
  operation: 'TL', labelled: true, performed_at: '2026-11-25T10:00:00+01:00', bulk_kg: '137.40', liters_obtained: '150.00', density_implied: '0.9160',
  category: 'evo', is_organic: false, certification: '', certification_name: '', residual_liters: '150.00', open: true, has_ddt: false, reversible: true,
  sign_available: false, labellable: false, labelled_at: null, performed_on: '2026-11-25', reversed_at: null,
  lines: [{ format: LAT5, units: 30, liters: '150.00', delivered_units: 0, available_units: 30 }],
}
let requests

function stub(routes) {
  requests = []
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const method = options.method || 'GET'
    const parsed = new URL(String(url), 'http://test')
    const path = parsed.pathname.replace(/^\/api\/v1/, '')
    const body = options.body ? JSON.parse(options.body) : undefined
    requests.push({ method, path, query: parsed.search, body, headers: options.headers || {} })
    const handler = routes[`${method} ${path}`]
    if (!handler) return json({ detail: 'not mocked' }, 404)
    const [status, answer] = typeof handler === 'function' ? handler(body, parsed) : handler
    return json(answer, status)
  }))
}
const page = (results) => [200, { count: results.length, next: null, results }]

beforeEach(() => {
  printed.length = 0
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('RunFlyout (the TL)', () => {
  const routes = (answer) => ({
    'GET /admin-policy/bottling/': [200, POLICY],
    'GET /packaging-formats/': page([LAT5, BOT1]),
    'GET /storage-tanks/': page([TANK, OTHER_TANK]),
    'POST /bottling/orders/41/runs/': answer,
  })

  it('ADM3-2: 137.40 kg into 29 cans and 5 bottles preview 150 L at 0.9160, then the lot assigned', async () => {
    stub(routes((body) => [201, { run: { ...RUN, ...body }, lot_code: 'L26-0007', warnings: [] }]))
    const onSaved = vi.fn()
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={onSaved} />)
    // the request's lines prefill the units; only the tanks with the customer's oil are offered
    expect(await screen.findByTestId('bottling-run-units-LAT5')).toHaveValue(30)
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    expect(within(screen.getByTestId('bottling-run-tank')).queryByText(/S2/)).toBeNull()
    fireEvent.change(screen.getByTestId('bottling-run-units-LAT5'), { target: { value: '29' } })
    fireEvent.change(screen.getByTestId('bottling-run-units-BOT100'), { target: { value: '5' } })
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    expect(screen.getByTestId('bottling-run-liters')).toHaveTextContent('150,00 L')
    expect(screen.getByTestId('bottling-run-density')).toHaveTextContent('0,9160')
    expect(screen.queryByTestId('bottling-run-density-warning')).toBeNull()
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    expect(await screen.findByTestId('bottling-run-lot')).toHaveTextContent('L26-0007')
    const sent = requests.find((request) => request.method === 'POST')
    expect(sent.body).toEqual({ tank_id: 3, bulk_kg: '137.40', lines: [{ format_id: 1, units: 29 }, { format_id: 2, units: 5 }], category: 'evo', labelled: true })
    expect(sent.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(onSaved).toHaveBeenCalled()
    expect(screen.queryByTestId('bottling-run-save')).toBeNull()
  })

  it('ADM3-4: 141.00 kg for 30 cans warns of the density before the save and saves anyway', async () => {
    stub(routes([201, { run: { ...RUN, bulk_kg: '141.00', density_implied: '0.9400' }, lot_code: 'L26-0008',
      warnings: [{ code: 'density_out_of_range', severity: 'warning', density: '0.9400', min: '0.9000', max: '0.9300' }] }]))
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    await screen.findByTestId('bottling-run-units-LAT5')
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '141' } })
    expect(screen.getByTestId('bottling-run-density-warning')).toHaveTextContent(/0,9400/)
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    const lot = await screen.findByTestId('bottling-run-lot')
    expect(within(lot).getByTestId('bottling-run-warning-density_out_of_range')).toBeInTheDocument()
  })

  it('a date past the SIAN term needs a reason; the lampante cannot be chosen; a refusal stays on screen', async () => {
    stub(routes([409, { detail: 'Giacenza insufficiente nella botte T001: disponibili 500.00 kg.', code: 'stock_negative', available_kg: '500.00' }]))
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    await screen.findByTestId('bottling-run-units-LAT5')
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    const lampante = within(screen.getByTestId('bottling-run-category')).getByRole('option', { name: /lampante/i })
    expect(lampante).toBeDisabled()
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '501' } })
    const past = new Date(Date.now() - 8 * 86_400_000)
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(past)
    fireEvent.change(screen.getByTestId('bottling-run-date'), { target: { value: day } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    expect(requests.some((request) => request.method === 'POST')).toBe(false)
    expect(screen.getByTestId('bottling-run-reason')).toBeInvalid()
    fireEvent.change(screen.getByTestId('bottling-run-reason'), { target: { value: 'Registrazione dimenticata' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    expect(await screen.findByTestId('bottling-run-error')).toHaveAttribute('data-code', 'stock_negative')
    const sent = requests.find((request) => request.method === 'POST')
    expect(sent.body).toMatchObject({ performed_at: day, reason: 'Registrazione dimenticata', bulk_kg: '501' })
    expect(day < millToday()).toBe(true)
  })
})

describe('DdtFlyout', () => {
  const ISSUED = {
    note: { id: 3, year: 2026, number: 12, label: '12/2026', total_liters: '150.00', total_kg: '0.00', copies: ['mill', 'customer'], lines: [] },
    warnings: [], closed_order_ids: [41],
  }

  it('ADM3-3: prefills the whole lot, issues the DDT, closes the request and prints', async () => {
    stub({
      'GET /bottling/lots/': page([RUN]),
      'GET /delivery-notes/bulk-candidates/': [200, { results: [{ movement_id: 77, tank: { id: 3, code: 'T001', sian_code: 'S1' }, kg: '10.00', moved_at: '2026-11-24T10:00:00+01:00' }] }],
      'POST /delivery-notes/': [201, ISSUED],
      'POST /delivery-notes/3/pdf/': [200, {}],
    })
    const onIssued = vi.fn()
    wrap(<DdtFlyout order={ORDER} onClose={vi.fn()} onIssued={onIssued} />)
    expect(await screen.findByTestId('ddt-line-L26-0007-LAT5')).toHaveValue(30)
    expect(screen.getByTestId('ddt-customer')).toHaveValue('C0007')
    expect(screen.getByTestId('ddt-total')).toHaveTextContent(/150,00 L/)
    // a withdrawal of the customer may join it
    fireEvent.click(screen.getByTestId('ddt-bulk-77'))
    fireEvent.change(screen.getByTestId('ddt-transport'), { target: { value: 'carrier' } })
    fireEvent.click(screen.getByTestId('ddt-issue'))
    expect(requests.some((request) => request.method === 'POST')).toBe(false) // the carrier is missing
    fireEvent.change(screen.getByTestId('ddt-carrier'), { target: { value: 'Trasporti Rapidi' } })
    fireEvent.click(screen.getByTestId('ddt-issue'))
    const issued = await screen.findByTestId('ddt-issued')
    expect(issued).toHaveTextContent('12/2026')
    expect(within(issued).getByTestId('ddt-closed-orders')).toBeInTheDocument()
    const sent = requests.find((request) => request.method === 'POST' && request.path === '/delivery-notes/')
    expect(sent.body).toEqual({
      customer_id: 7, transport_by: 'carrier', carrier_name: 'Trasporti Rapidi',
      lines: [{ kind: 'packaged', run_id: 9, format_id: 1, units: 30 }, { kind: 'bulk', movement_id: 77 }],
    })
    expect(sent.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(onIssued).toHaveBeenCalled()
    fireEvent.click(within(issued).getByTestId('ddt-print'))
    await waitFor(() => expect(printed).toEqual([{ filename: 'ddt-2026-12.pdf' }]))
    expect(requests.at(-1)).toMatchObject({ method: 'POST', path: '/delivery-notes/3/pdf/' })
  })

  it('a past date needs a reason, more units than the lot are refused before sending, the server code is translated', async () => {
    stub({
      'GET /bottling/lots/': page([RUN]),
      'GET /delivery-notes/bulk-candidates/': [200, { results: [] }],
      'POST /delivery-notes/': [409, { detail: 'Il DDT 11/2026 è del 20/11/2026: la data non può precederlo.', code: 'ddt_date_before_previous',
        previous_number: 11, previous_issued_on: '2026-11-20' }],
    })
    wrap(<DdtFlyout order={ORDER} onClose={vi.fn()} onIssued={vi.fn()} />)
    fireEvent.change(await screen.findByTestId('ddt-line-L26-0007-LAT5'), { target: { value: '31' } })
    fireEvent.click(screen.getByTestId('ddt-issue'))
    expect(requests.some((request) => request.method === 'POST')).toBe(false)
    fireEvent.change(screen.getByTestId('ddt-line-L26-0007-LAT5'), { target: { value: '30' } })
    const yesterday = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() - 86_400_000))
    fireEvent.change(screen.getByTestId('ddt-date'), { target: { value: yesterday } })
    fireEvent.click(screen.getByTestId('ddt-issue'))
    expect(requests.some((request) => request.method === 'POST')).toBe(false)
    fireEvent.change(screen.getByTestId('ddt-backdate-reason'), { target: { value: 'Merce consegnata ieri sera' } })
    fireEvent.click(screen.getByTestId('ddt-issue'))
    expect(await screen.findByTestId('ddt-error')).toHaveAttribute('data-code', 'ddt_date_before_previous')
    expect(requests.find((request) => request.method === 'POST').body).toMatchObject({ issued_on: yesterday, backdate_reason: 'Merce consegnata ieri sera' })
  })
})

describe('OrderFlyout', () => {
  const withRun = { ...ORDER, can_edit_lines: false, bottled_liters: '150.00', runs: [RUN] }

  it('shows the lines, the lot with its balance and the actions of the role', async () => {
    stub({ 'GET /bottling/orders/41/': [200, withRun] })
    wrap(<OrderFlyout orderId={41} user={{ role: 'office', policy_roles: { stock_adjustment_roles: 'admins' } }} onClose={vi.fn()} onChanged={vi.fn()} />)
    expect(await screen.findByTestId('bottling-order-line-LAT5')).toHaveTextContent('30')
    expect(screen.getByTestId('bottling-expected-liters')).toHaveTextContent('150,00 L')
    const lot = screen.getByTestId('bottling-lot-row-L26-0007')
    expect(within(lot).getByTestId('bottling-lot-line-L26-0007-LAT5')).toHaveTextContent(/30/)
    // the reversal follows stock_adjustment_roles (admins): not for the office
    expect(within(lot).queryByTestId('bottling-run-reverse')).toBeNull()
    expect(screen.getByTestId('bottling-run-new')).toBeInTheDocument()
    expect(screen.getByTestId('ddt-new')).toBeInTheDocument()
    expect(screen.getByTestId('bottling-order-close')).toBeInTheDocument()
    expect(screen.queryByTestId('bottling-order-cancel')).toBeNull()
    expect(screen.queryByTestId('bottling-order-edit')).toBeNull()
  })

  it('closing with litres left says which lots; the admin reverses a lot with a reason', async () => {
    let order = withRun
    stub({
      'GET /bottling/orders/41/': () => [200, order],
      'POST /bottling/orders/41/close/': [409, { detail: 'Alcuni lotti non sono stati restituiti per intero.', code: 'liters_mismatch',
        lots: [{ run_id: 9, lot_code: 'L26-0007', residual_liters: '150.00', units_by_format: { LAT5: 30 } }] }],
      'POST /bottling/runs/9/reverse/': () => {
        order = { ...withRun, runs: [{ ...RUN, reversed_at: '2026-11-25T11:00:00+01:00', reversible: false, open: false }] }
        return [200, { run: order.runs[0], order }]
      },
    })
    const onChanged = vi.fn()
    wrap(<OrderFlyout orderId={41} user={{ role: 'admin' }} onClose={vi.fn()} onChanged={onChanged} />)
    fireEvent.click(await screen.findByTestId('bottling-order-close'))
    expect(await screen.findByTestId('bottling-order-action-error')).toHaveTextContent(/L26-0007/)
    fireEvent.click(screen.getByTestId('bottling-run-reverse'))
    const modal = await screen.findByTestId('bottling-run-reverse-modal')
    fireEvent.change(within(modal).getByTestId('bottling-run-reverse-reason'), { target: { value: 'Confezioni contate due volte' } })
    fireEvent.click(within(modal).getByTestId('bottling-run-reverse-confirm'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(requests.find((request) => request.path === '/bottling/runs/9/reverse/').body).toEqual({ reason: 'Confezioni contate due volte' })
    expect(await screen.findByTestId('bottling-lot-reversed')).toBeInTheDocument()
  })
})

// The categories of a milling, the oil awaiting classification confirmed, the DOP/IGP lot always labelled.
describe('RunFlyout: category and labelling', () => {
  const DOP_TANK = { ...TANK, origins: [{ is_organic: false, certification: 'dop', certification_name: 'Terra di Bari' }], mixed_origin: null }
  const routes = (tank, answer, policy = POLICY) => ({
    'GET /admin-policy/bottling/': [200, policy],
    'GET /packaging-formats/': page([LAT5, BOT1]),
    'GET /storage-tanks/': page([tank, OTHER_TANK]),
    'POST /bottling/orders/41/runs/': answer,
  })

  it('offers the categories of a milling only and saves the oil awaiting classification once confirmed', async () => {
    stub(routes(TANK, (body) => [201, { run: { ...RUN, category: body.category }, lot_code: 'L26-0007',
      warnings: [{ code: 'tl_unclassified', severity: 'warning', category: 'pending' }] }]))
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    await screen.findByTestId('bottling-run-units-LAT5')
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    const select = screen.getByTestId('bottling-run-category')
    expect(within(select).getAllByRole('option').map((option) => option.value)).toEqual(['evo', 'virgin', 'pending', 'lampante'])
    expect(select).toHaveValue('evo')
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    fireEvent.change(select, { target: { value: 'pending' } })
    expect(screen.getByTestId('bottling-run-unclassified')).toHaveTextContent(/ICQRF/)
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    expect(requests.some((request) => request.method === 'POST')).toBe(false)
    expect(screen.getByTestId('bottling-run-unclassified-required')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('bottling-run-unclassified-confirm'))
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    expect(await screen.findByTestId('bottling-run-lot')).toHaveTextContent('L26-0007')
    const sent = requests.find((request) => request.method === 'POST')
    expect(sent.body).toMatchObject({ category: 'pending', acknowledge: ['tl_unclassified'] })
    expect(screen.getByTestId('bottling-run-warning-tl_unclassified')).toBeInTheDocument()
  })

  it('a tank of DOP/IGP oil gives a labelled lot (TL), whatever the default of the rules', async () => {
    stub(routes(DOP_TANK, (body) => [201, { run: { ...RUN, ...body, certification: 'dop', certification_name: 'Terra di Bari', origin_code: '13' },
      lot_code: 'L26-0008', warnings: [] }], { ...POLICY, bottling_default_labelled: false }))
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    await screen.findByTestId('bottling-run-units-LAT5')
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    expect(screen.getByTestId('bottling-run-dop')).toHaveTextContent(/DOP.*13.*Terra di Bari/)
    const labelled = screen.getByTestId('bottling-run-labelled')
    expect(labelled).toBeChecked()
    expect(labelled).toBeDisabled()
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    await screen.findByTestId('bottling-run-lot')
    expect(requests.find((request) => request.method === 'POST').body).toMatchObject({ labelled: true, category: 'evo' })
  })

  it('a TL1 of a DOP/IGP lot refused by the server says why', async () => {
    stub(routes(TANK, [409, { detail: 'Un olio DOP/IGP non si confeziona senza etichetta (TL1).', code: 'tl1_not_allowed_dop', certification: 'igp' }],
      { ...POLICY, bottling_default_labelled: false }))
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    await screen.findByTestId('bottling-run-units-LAT5')
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    expect(screen.getByTestId('bottling-run-labelled')).not.toBeChecked()
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    const error = await screen.findByTestId('bottling-run-error')
    expect(error).toHaveAttribute('data-code', 'tl1_not_allowed_dop')
    expect(error).toHaveTextContent(/IGP.*TL1/)
  })
})

describe('OrderFlyout, the TL2 of a TL1 lot', () => {
  const TL1 = { ...RUN, operation: 'TL1', labelled: false, sign_available: true, labellable: true, labelled_at: null, performed_on: '2026-11-20' }

  it('records "etichettato il" with its key; the lot then shows the date and no sign', async () => {
    let run = TL1
    stub({
      'GET /bottling/orders/41/': () => [200, { ...ORDER, can_edit_lines: false, runs: [run] }],
      'GET /admin-policy/bottling/': [200, POLICY],
      'POST /bottling/runs/9/labelled/': () => {
        run = { ...TL1, sign_available: false, labellable: false, labelled_at: '2026-11-25T10:00:00+01:00' }
        return [200, { run, warnings: [], order: { ...ORDER, runs: [run] } }]
      },
    })
    const onChanged = vi.fn()
    wrap(<OrderFlyout orderId={41} user={{ role: 'office' }} onClose={vi.fn()} onChanged={onChanged} />)
    const lot = await screen.findByTestId('bottling-lot-row-L26-0007')
    expect(within(lot).getByTestId('bottling-run-sign')).toBeInTheDocument()
    fireEvent.click(within(lot).getByTestId('bottling-run-labelled'))
    const modal = await screen.findByTestId('bottling-run-labelled-modal')
    const date = within(modal).getByTestId('bottling-run-labelled-date')
    expect(date).toHaveValue(millToday())
    expect(date).toHaveAttribute('min', '2026-11-20')
    fireEvent.click(within(modal).getByTestId('bottling-run-labelled-confirm'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    const sent = requests.find((request) => request.path === '/bottling/runs/9/labelled/')
    expect(sent.body).toEqual({ labelled_on: millToday() })
    expect(sent.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    await expectToast('Etichettatura del lotto L26-0007 registrata.')
    const after = await screen.findByTestId('bottling-lot-labelled')
    expect(after).toHaveTextContent(/25\/11\/(20)?26/)
    expect(screen.queryByTestId('bottling-run-sign')).toBeNull()
    expect(screen.queryByTestId('bottling-run-labelled')).toBeNull()
  })

  it('a date past the SIAN term asks a reason; a date before the TL is never sent; a refusal stays in the modal', async () => {
    stub({
      'GET /bottling/orders/41/': [200, { ...ORDER, can_edit_lines: false, runs: [{ ...TL1, performed_on: '2026-01-02' }] }],
      'GET /admin-policy/bottling/': [200, POLICY],
      'POST /bottling/runs/9/labelled/': [409, { detail: 'Il lotto è già stato restituito.', code: 'lot_delivered', run_id: 9 }],
    })
    wrap(<OrderFlyout orderId={41} user={{ role: 'admin' }} onClose={vi.fn()} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByTestId('bottling-run-labelled'))
    const modal = await screen.findByTestId('bottling-run-labelled-modal')
    fireEvent.change(within(modal).getByTestId('bottling-run-labelled-date'), { target: { value: '2026-01-01' } })
    fireEvent.click(within(modal).getByTestId('bottling-run-labelled-confirm'))
    expect(requests.some((request) => request.method === 'POST')).toBe(false)
    const late = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() - 8 * 86_400_000))
    fireEvent.change(within(modal).getByTestId('bottling-run-labelled-date'), { target: { value: late } })
    fireEvent.click(within(modal).getByTestId('bottling-run-labelled-confirm'))
    expect(requests.some((request) => request.method === 'POST')).toBe(false)
    fireEvent.change(within(modal).getByTestId('bottling-run-labelled-reason'), { target: { value: 'Etichette applicate in ritardo' } })
    fireEvent.click(within(modal).getByTestId('bottling-run-labelled-confirm'))
    expect(await within(modal).findByTestId('bottling-run-labelled-error')).toHaveAttribute('data-code', 'lot_delivered')
    expect(requests.find((request) => request.method === 'POST').body).toEqual({ labelled_on: late, reason: 'Etichette applicate in ritardo' })
    expect(screen.getByTestId('bottling-run-labelled-modal')).toBeInTheDocument()
  })

  it('a TL lot, a viewer and a lot labelled since get no "etichettato il"; a failed load has its retry', async () => {
    stub({ 'GET /bottling/orders/41/': [200, { ...ORDER, can_edit_lines: false, runs: [{ ...RUN, labellable: false }] }] })
    const { unmount } = wrap(<OrderFlyout orderId={41} user={{ role: 'office' }} onClose={vi.fn()} onChanged={vi.fn()} />)
    await screen.findByTestId('bottling-lot-row-L26-0007')
    expect(screen.queryByTestId('bottling-run-labelled')).toBeNull()
    unmount()
    stub({ 'GET /bottling/orders/41/': [500, { detail: 'Errore del server' }] })
    wrap(<OrderFlyout orderId={41} user={{ role: 'office' }} onClose={vi.fn()} onChanged={vi.fn()} />)
    const retry = await screen.findByTestId('bottling-order-retry')
    fireEvent.click(retry)
    await waitFor(() => expect(requests.filter((request) => request.path === '/bottling/orders/41/').length).toBe(2))
  })
})

describe('RunFlyout: the origin of the lot', () => {
  const ORIGINS = { ...POLICY, default_origin_code: '1', origin_codes: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14'] }
  const DOP_TANK = { ...TANK, origins: [{ is_organic: false, certification: 'dop', certification_name: 'Terra di Bari' }], mixed_origin: null }
  const routes = (tank, answer) => ({
    'GET /admin-policy/bottling/': [200, ORIGINS],
    'GET /packaging-formats/': page([LAT5, BOT1]),
    'GET /storage-tanks/': page([tank, OTHER_TANK]),
    'POST /bottling/orders/41/runs/': answer,
  })
  const saved = (body) => [201, { run: { ...RUN, ...body }, lot_code: 'L26-0007', warnings: [] }]

  it('proposes the default origin of the rules and sends it only when it changes', async () => {
    stub(routes(TANK, saved))
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    const origin = await screen.findByTestId('bottling-run-origin')
    expect(origin).toHaveValue('1')
    // the DOP/IGP origins are the lots of a DOP/IGP tank only
    expect(within(origin).getAllByRole('option').map((option) => option.value)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'])
    expect(within(origin).getByRole('option', { name: '1 - Italia' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    fireEvent.change(origin, { target: { value: '5' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    await screen.findByTestId('bottling-run-lot')
    expect(requests.find((request) => request.method === 'POST').body).toMatchObject({ origin_code: '5', category: 'evo' })
  })

  it('leaves the default to the server', async () => {
    stub(routes(TANK, saved))
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    await screen.findByTestId('bottling-run-origin')
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    await screen.findByTestId('bottling-run-lot')
    expect(requests.find((request) => request.method === 'POST').body).not.toHaveProperty('origin_code')
  })

  it('never offers a DOP/IGP default of the rules for a tank without certification: it proposes and sends another', async () => {
    stub({ ...routes(TANK, saved), 'GET /admin-policy/bottling/': [200, { ...ORIGINS, default_origin_code: '13' }] })
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    const origin = await screen.findByTestId('bottling-run-origin')
    await waitFor(() => expect(origin).toHaveValue('1'))
    // the DOP/IGP origins stay to the lots of a DOP/IGP tank
    expect(within(origin).getAllByRole('option').map((option) => option.value)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'])
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    await screen.findByTestId('bottling-run-lot')
    // sent: without it the server would give the lot its DOP/IGP default
    expect(requests.find((request) => request.method === 'POST').body).toMatchObject({ origin_code: '1' })
  })

  it('sends the origin chosen instead of a DOP/IGP default of the rules', async () => {
    stub({ ...routes(TANK, saved), 'GET /admin-policy/bottling/': [200, { ...ORIGINS, default_origin_code: '13' }] })
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    const origin = await screen.findByTestId('bottling-run-origin')
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    fireEvent.change(origin, { target: { value: '1' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    await screen.findByTestId('bottling-run-lot')
    expect(requests.find((request) => request.method === 'POST').body).toMatchObject({ origin_code: '1' })
  })

  it('asks for the origin under its field when the server refuses a DOP/IGP default (origin_required)', async () => {
    stub({ ...routes(TANK, [400, { detail: "Indica l'origine del lotto.", code: 'origin_required', field: 'origin_code' }]),
      'GET /admin-policy/bottling/': [200, { ...ORIGINS, default_origin_code: '13' }] })
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    const origin = await screen.findByTestId('bottling-run-origin')
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    await waitFor(() => expect(origin).toHaveAttribute('aria-invalid', 'true'))
    expect(screen.queryByTestId('bottling-run-error')).toBeNull()
  })

  it('sends the origin of the old default once the server asked for one (the rules changed meanwhile)', async () => {
    let attempts = 0
    stub({ ...routes(TANK, () => {
      attempts += 1
      return attempts === 1 ? [400, { detail: "Indica l'origine del lotto.", code: 'origin_required', field: 'origin_code' }] : saved({})
    }) })
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    const origin = await screen.findByTestId('bottling-run-origin')
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    await waitFor(() => expect(origin).toHaveAttribute('aria-invalid', 'true'))
    // the default the form read ('1') is not the server's any more
    fireEvent.change(origin, { target: { value: '1' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    await screen.findByTestId('bottling-run-lot')
    expect(requests.filter((request) => request.method === 'POST').map((request) => request.body.origin_code)).toEqual([undefined, '1'])
  })

  it('says the origin is needed in the general error when the form has no origin to choose', async () => {
    stub({ ...routes(TANK, [400, { detail: "Indica l'origine del lotto.", code: 'origin_required', field: 'origin_code' }]),
      'GET /admin-policy/bottling/': [200, { ...ORIGINS, origin_codes: [] }] })
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    await screen.findByTestId('bottling-run-units-LAT5')
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    expect(screen.queryByTestId('bottling-run-origin')).toBeNull()
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    expect(await screen.findByTestId('bottling-run-error')).toHaveTextContent("Scegli l'origine del lotto")
  })

  it('has no choice for a tank of DOP/IGP oil: the server gives it its origin', async () => {
    stub(routes(DOP_TANK, saved))
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    await screen.findByTestId('bottling-run-units-LAT5')
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    expect(screen.getByTestId('bottling-run-dop')).toBeInTheDocument()
    expect(screen.queryByTestId('bottling-run-origin')).toBeNull()
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    await screen.findByTestId('bottling-run-lot')
    expect(requests.find((request) => request.method === 'POST').body).not.toHaveProperty('origin_code')
  })
})

describe('RunFlyout: the category of the register', () => {
  const view = (category) => [200, { tank: { id: 3, code: 'T001' }, owners: [
    { customer: { id: 8, customer_number: 'C0008' }, category: 'evo' },
    { customer: { id: 7, customer_number: 'C0007' }, category },
  ] }]
  const routes = (register) => ({
    'GET /admin-policy/bottling/': [200, POLICY],
    'GET /packaging-formats/': page([LAT5, BOT1]),
    'GET /storage-tanks/': page([TANK, OTHER_TANK]),
    'GET /quality/tanks/3/': register,
    'POST /bottling/orders/41/runs/': (body) => [201, { run: { ...RUN, ...body }, lot_code: 'L26-0007', warnings: [] }],
  })

  it("proposes the category of the customer's oil in the tank, as the register has it", async () => {
    stub(routes(view('virgin')))
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    await screen.findByTestId('bottling-run-units-LAT5')
    const category = screen.getByTestId('bottling-run-category')
    await waitFor(() => expect(category).toHaveValue('virgin'))
    expect(screen.getByText('Nel registro SIAN: Olio di oliva vergine')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    await screen.findByTestId('bottling-run-lot')
    expect(requests.find((request) => request.method === 'POST').body).toMatchObject({ category: 'virgin' })
  })

  it('keeps the category the office chose', async () => {
    stub(routes(view('virgin')))
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    await screen.findByTestId('bottling-run-units-LAT5')
    fireEvent.change(screen.getByTestId('bottling-run-category'), { target: { value: 'pending' } })
    await screen.findByText('Nel registro SIAN: Olio di oliva vergine')
    expect(screen.getByTestId('bottling-run-category')).toHaveValue('pending')
  })

  it('never proposes the lampante, and says what the register has', async () => {
    stub(routes(view('lampante')))
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    await screen.findByTestId('bottling-run-units-LAT5')
    expect(await screen.findByText('Nel registro SIAN: Olio di oliva lampante')).toBeInTheDocument()
    expect(screen.getByTestId('bottling-run-category')).toHaveValue('evo')
  })

  it('without the register the office chooses: extra virgin, no hint', async () => {
    stub(routes([403, { detail: 'Non consentito.' }]))
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={vi.fn()} />)
    await screen.findByTestId('bottling-run-units-LAT5')
    await waitFor(() => expect(requests.some((request) => request.path === '/quality/tanks/3/')).toBe(true))
    expect(screen.getByTestId('bottling-run-category')).toHaveValue('evo')
    expect(screen.queryByText(/Nel registro SIAN/)).toBeNull()
  })
})

describe('LabelledModal: the SIAN code of the labelling', () => {
  it("is TL2 for a customer's lot and L2 for a lot of the mill", async () => {
    stub({ 'GET /admin-policy/bottling/': [200, POLICY] })
    const { unmount } = wrap(<LabelledModal run={{ ...RUN, operation: 'TL1', mill_lot: false }} onClose={vi.fn()} onDone={vi.fn()} />)
    expect(await screen.findByText('Etichettatura del lotto L26-0007 (TL2)')).toBeInTheDocument()
    unmount()
    wrap(<LabelledModal run={{ ...RUN, operation: 'L1', mill_lot: true, customer: null, order_id: null }} onClose={vi.fn()} onDone={vi.fn()} />)
    expect(await screen.findByText('Etichettatura del lotto L26-0007 (L2)')).toBeInTheDocument()
    expect(screen.queryByText(/\(TL2\)/)).toBeNull()
  })
})
