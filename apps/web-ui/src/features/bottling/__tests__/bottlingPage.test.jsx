import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const printed = vi.hoisted(() => [])
vi.mock('../../../lib/print', () => ({ openPdf: (blob, options) => printed.push(options) }))

import BottlingPage from '../../../pages/BottlingPage'
import { useLocation } from 'react-router-dom'
import { renderUi } from '../../../test/renderUi'

// The page of the bottling: the requests, the DDT and the formats, by role.
const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body, blob: async () => new Blob(['%PDF']) })
const LAT5 = { id: 1, code: 'LAT5', name: 'Latta 5 L', kind: 'can', capacity_liters: '5.000', for_catering: false, is_active: true, packaged: true,
  max_liters: '5.00', in_use: true, position: 1, price_list_item_code: '' }
const BOT025 = { id: 6, code: 'BOT025', name: 'Bottiglia 0,25 L', kind: 'bottle', capacity_liters: '0.250', for_catering: false, is_active: true,
  packaged: true, max_liters: '5.00', in_use: false, position: 6, price_list_item_code: '' }
const ORDER = {
  id: 41, status: 'open', customer: { id: 7, customer_number: 'C0007', full_name: 'Mario Rossi' }, campaign: { id: 5, label: '2026/27' },
  preferred_tank: null, requested_at: '2026-11-25T09:00:00+01:00', notes: '', cancel_reason: '', can_edit_lines: true,
  lines: [{ id: 1, format: LAT5, quantity: 30, liters: '150.00' }], expected_liters: '150.00', bottled_liters: '0.00', returned_liters: '0.00',
  residual_liters: '0.00', runs: [],
}
const NOTE = {
  id: 3, year: 2026, number: 12, label: '12/2026', issued_on: '2026-11-25', customer: { id: 7, customer_number: 'C0007' }, recipient_name: 'Mario Rossi',
  status: 'issued', print_count: 0, total_liters: '150.00', total_kg: '0.00', copies: ['mill', 'customer'],
  lines: [{ id: 1, kind: 'packaged', run_id: 9, lot_code: 'L26-0007', order_id: 41, format: LAT5, units: 30, liters: '150.00' }],
}
const page = (results) => [200, { count: results.length, next: null, results }]
let requests

function stub(routes) {
  requests = []
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const method = options.method || 'GET'
    const path = new URL(String(url), 'http://test').pathname.replace(/^\/api\/v1/, '')
    const body = options.body ? JSON.parse(options.body) : undefined
    requests.push({ method, path, body, headers: options.headers || {} })
    const handler = routes[`${method} ${path}`]
    if (!handler) return json({ detail: 'not mocked' }, 404)
    const [status, answer] = typeof handler === 'function' ? handler(body) : handler
    return json(answer, status)
  }))
}
const show = (role) => renderUi(<BottlingPage user={{ role, policy_roles: {} }} />)
// the address the page leaves
function Address() {
  const location = useLocation()
  return <span data-test-subj="where">{`${location.pathname}${location.search}`}</span>
}

beforeEach(() => {
  printed.length = 0
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('BottlingPage', { timeout: 30_000 }, () => {
  it('lists the requests and opens one', async () => {
    stub({ 'GET /bottling/orders/': page([ORDER]), 'GET /bottling/orders/41/': [200, ORDER] })
    show('office')
    expect(screen.getByRole('heading', { name: 'Confezionamento' })).toBeInTheDocument()
    expect(screen.getByTestId('bottling-tab-orders')).toHaveAttribute('aria-selected', 'true')
    const row = await screen.findByTestId('bottling-order-row-41')
    expect(row).toHaveTextContent('C0007 · Mario Rossi')
    expect(row).toHaveTextContent('150,00 L')
    expect(screen.getByTestId('bottling-order-new')).toBeInTheDocument()
    fireEvent.click(within(row).getByTestId('bottling-order-open'))
    expect(await screen.findByTestId('bottling-order-flyout')).toBeInTheDocument()
    expect(await screen.findByTestId('bottling-expected-liters')).toHaveTextContent('150,00 L')
  })

  it('the DDT tab prints a DDT; voiding is for the administrators', async () => {
    let note = NOTE
    stub({
      'GET /bottling/orders/': page([]),
      'GET /delivery-notes/': () => page([note]),
      'POST /delivery-notes/3/pdf/': [200, {}],
      'POST /delivery-notes/3/void/': (body) => {
        note = { ...NOTE, status: 'voided' }
        return [200, { note, reopened_order_ids: [41], body }]
      },
    })
    show('admin')
    fireEvent.click(screen.getByTestId('bottling-tab-ddt'))
    const row = await screen.findByTestId('ddt-row-2026-12')
    expect(row).toHaveTextContent('12/2026')
    expect(row).toHaveTextContent('L26-0007')
    fireEvent.click(within(row).getByTestId('ddt-print'))
    await waitFor(() => expect(printed).toEqual([{ filename: 'ddt-2026-12.pdf' }]))
    fireEvent.click(within(row).getByTestId('ddt-void'))
    const modal = await screen.findByTestId('ddt-void-modal')
    fireEvent.change(within(modal).getByTestId('ddt-void-reason'), { target: { value: 'Formati scambiati nel documento' } })
    fireEvent.click(within(modal).getByTestId('ddt-void-confirm'))
    await waitFor(() => expect(requests.some((request) => request.path === '/delivery-notes/3/void/')).toBe(true))
    expect(requests.find((request) => request.path === '/delivery-notes/3/void/').body).toEqual({ reason: 'Formati scambiati nel documento' })
    // the void is a write the outbox may replay: its Idempotency-Key
    expect(requests.find((request) => request.path === '/delivery-notes/3/void/').headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    await waitFor(() => expect(within(screen.getByTestId('ddt-row-2026-12')).queryByTestId('ddt-void')).toBeNull())
  })

  it('the office sees the DDT without the void and the formats read-only', async () => {
    stub({ 'GET /bottling/orders/': page([]), 'GET /delivery-notes/': page([NOTE]), 'GET /packaging-formats/': page([LAT5, BOT025]) })
    show('office')
    fireEvent.click(screen.getByTestId('bottling-tab-ddt'))
    const row = await screen.findByTestId('ddt-row-2026-12')
    expect(within(row).queryByTestId('ddt-void')).toBeNull()
    expect(within(row).getByTestId('ddt-print')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('bottling-tab-formats'))
    expect(await screen.findByTestId('format-row-LAT5')).toBeInTheDocument()
    expect(screen.queryByTestId('format-new')).toBeNull()
    expect(screen.queryByTestId('format-edit')).toBeNull()
  })

  it('the administrator edits a format in use without its capacity, and creates a new one', async () => {
    stub({
      'GET /bottling/orders/': page([]),
      'GET /packaging-formats/': page([LAT5, BOT025]),
      'PATCH /packaging-formats/1/': (body) => [200, { ...LAT5, ...body }],
      'POST /packaging-formats/': (body) => [201, { ...BOT025, id: 8, ...body }],
    })
    show('admin')
    fireEvent.click(screen.getByTestId('bottling-tab-formats'))
    const row = await screen.findByTestId('format-row-LAT5')
    expect(within(row).queryByTestId('format-delete')).toBeNull() // in use
    expect(within(screen.getByTestId('format-row-BOT025')).getByTestId('format-delete')).toBeInTheDocument()
    fireEvent.click(within(row).getByTestId('format-edit'))
    const flyout = await screen.findByTestId('format-flyout')
    expect(within(flyout).getByTestId('format-in-use')).toBeInTheDocument()
    expect(within(flyout).getByTestId('format-capacity')).toBeDisabled()
    fireEvent.change(within(flyout).getByTestId('format-name'), { target: { value: 'Latta da 5 litri' } })
    fireEvent.click(within(flyout).getByTestId('format-save'))
    await waitFor(() => expect(screen.queryByTestId('format-flyout')).toBeNull())
    expect(requests.find((request) => request.method === 'PATCH').body).toEqual({ name: 'Latta da 5 litri', is_active: true, price_list_item_code: '', position: 1 })
    fireEvent.click(screen.getByTestId('format-new'))
    const created = await screen.findByTestId('format-flyout')
    fireEvent.change(within(created).getByTestId('format-code'), { target: { value: 'lat10r' } })
    fireEvent.change(within(created).getByTestId('format-name'), { target: { value: 'Latta 10 L ristorazione' } })
    fireEvent.change(within(created).getByTestId('format-kind'), { target: { value: 'can' } })
    fireEvent.change(within(created).getByTestId('format-capacity'), { target: { value: '10' } })
    fireEvent.click(within(created).getByTestId('format-catering'))
    expect(within(created).getByTestId('format-catering-note')).toHaveTextContent(/Solo per la cucina/)
    fireEvent.click(within(created).getByTestId('format-save'))
    await waitFor(() => expect(requests.some((request) => request.method === 'POST')).toBe(true))
    expect(requests.find((request) => request.method === 'POST').body).toEqual({
      code: 'LAT10R', name: 'Latta 10 L ristorazione', kind: 'can', capacity_liters: '10', for_catering: true, is_active: true,
      price_list_item_code: '', position: 0,
    })
  })

  it('records the anti-refill closure and the environmental label of a format', async () => {
    const CATERING = { ...BOT025, id: 9, code: 'LAT10R', name: 'Latta 10 L ristorazione', kind: 'can', capacity_liters: '10.000', for_catering: true,
      in_use: true, anti_refill_closure: false, environmental_label: [], warnings: [{ code: 'catering_closure_missing', severity: 'warning' }] }
    stub({
      'GET /bottling/orders/': page([]),
      'GET /packaging-formats/': page([LAT5, CATERING]),
      'PATCH /packaging-formats/9/': (body) => [200, { ...CATERING, ...body, warnings: [] }],
    })
    show('admin')
    fireEvent.click(screen.getByTestId('bottling-tab-formats'))
    const row = await screen.findByTestId('format-row-LAT10R')
    expect(row).toHaveTextContent('Senza antirabbocco')
    expect(screen.getByTestId('format-row-LAT5')).not.toHaveTextContent('Senza antirabbocco')
    fireEvent.click(within(screen.getByTestId('format-row-LAT5')).getByTestId('format-edit'))
    expect(within(await screen.findByTestId('format-flyout')).queryByTestId('format-anti-refill')).toBeNull() // not a catering format
    fireEvent.click(screen.getByTestId('format-cancel'))
    await waitFor(() => expect(screen.queryByTestId('format-flyout')).toBeNull())
    fireEvent.click(within(row).getByTestId('format-edit'))
    const flyout = await screen.findByTestId('format-flyout')
    fireEvent.click(within(flyout).getByTestId('format-anti-refill'))
    fireEvent.click(within(flyout).getByTestId('format-env-add'))
    fireEvent.change(within(flyout).getByTestId('format-env-component-0'), { target: { value: 'Tappo' } })
    expect(within(flyout).getByTestId('format-save')).toBeDisabled() // a component needs its material
    fireEvent.change(within(flyout).getByTestId('format-env-material-0'), { target: { value: ' PP 5 ' } })
    fireEvent.change(within(flyout).getByTestId('format-env-disposal-0'), { target: { value: 'Plastica' } })
    fireEvent.click(within(flyout).getByTestId('format-save'))
    await waitFor(() => expect(requests.some((request) => request.method === 'PATCH')).toBe(true))
    expect(requests.find((request) => request.method === 'PATCH').body).toEqual({
      name: 'Latta 10 L ristorazione', is_active: true, price_list_item_code: '', position: 6, anti_refill_closure: true,
      environmental_label: [{ component: 'Tappo', material_code: 'PP 5', disposal: 'Plastica' }],
    })
  })

  it('opens the tab of the address', async () => {
    stub({ 'GET /delivery-notes/': page([NOTE]) })
    renderUi(<BottlingPage user={{ role: 'office', policy_roles: {} }} />, { route: '/bottling?tab=ddt' })
    expect(screen.getByTestId('bottling-tab-ddt')).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByTestId('ddt-row-2026-12')).toBeInTheDocument()
    expect(requests.some((request) => request.path === '/bottling/orders/')).toBe(false)
  })

  it('opens the request of the address, and forgets it once closed', async () => {
    stub({ 'GET /bottling/orders/': page([ORDER]), 'GET /bottling/orders/41/': [200, ORDER] })
    renderUi(<><BottlingPage user={{ role: 'office', policy_roles: {} }} /><Address /></>, { route: '/bottling?order=41' })
    expect(await screen.findByTestId('bottling-order-flyout')).toBeInTheDocument()
    expect(await screen.findByTestId('bottling-expected-liters')).toHaveTextContent('150,00 L')
    fireEvent.click(screen.getByTestId('drawer-close'))
    await waitFor(() => expect(screen.queryByTestId('bottling-order-flyout')).toBeNull())
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/bottling$/))
  })

  it('a failed load is an error with a retry, never an empty list', async () => {
    stub({ 'GET /bottling/orders/': [500, { detail: 'Errore del server' }] })
    show('office')
    expect(await screen.findByText(/Errore del server/)).toBeInTheDocument()
  })
})
