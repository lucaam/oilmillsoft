import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const toasts = vi.hoisted(() => [])
vi.mock('../../../notifications/NotificationProvider', () => ({ useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }) }))
const printed = vi.hoisted(() => [])
vi.mock('../../../lib/print', () => ({ openPdf: (blob, options) => printed.push(options) }))
// the customer pickers search the server: a button that picks the customer 7 is enough here
vi.mock('../../../components/CustomerComboBox', () => ({
  default: ({ onChange, 'data-test-subj': subj }) => <button type="button" data-test-subj={subj} onClick={() => onChange(7)}>pick</button>,
}))
vi.mock('../../../ui/CustomerPicker', () => ({
  default: ({ onChange, 'data-test-subj': subj }) => <button type="button" data-test-subj={subj} onClick={() => onChange(7)}>pick</button>,
}))

import BottlingPage from '../../../pages/BottlingPage'
import OrderFlyout from '../OrderFlyout'
import RunFlyout from '../RunFlyout'

// What the bottling page does beyond its main flows: a new request from the tab, the edit, cancel
// and close of a request, the sign of an unlabelled lot, the delete of an unused format, a DDT
// chosen by customer, the empty lists and a double click on a save. Every request is expected:
// an unexpected one fails the test.
const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body, blob: async () => new Blob(['%PDF']) })
const page = (results) => [200, { count: results.length, next: null, results }]
const LAT5 = { id: 1, code: 'LAT5', name: 'Latta 5 L', kind: 'can', capacity_liters: '5.000', for_catering: false, is_active: true, packaged: true,
  max_liters: '5.00', in_use: true, position: 1, price_list_item_code: '' }
const BOT025 = { id: 6, code: 'BOT025', name: 'Bottiglia 0,25 L', kind: 'bottle', capacity_liters: '0.250', for_catering: false, is_active: true,
  packaged: true, max_liters: '5.00', in_use: false, position: 6, price_list_item_code: '' }
const TANK = { id: 3, code: 'T001', sian_code: 'S1', name: 'Botte Nord', retired_at: null, owners: [{ customer_id: 7, customer_number: 'C0007', kg: '500.00', liters: '545.85' }] }
const ORDER = {
  id: 41, status: 'open', customer: { id: 7, customer_number: 'C0007', full_name: 'Mario Rossi' }, campaign: { id: 5, label: '2026/27' },
  preferred_tank: null, requested_at: '2026-11-25T09:00:00+01:00', notes: '', cancel_reason: '', can_edit_lines: true,
  lines: [{ id: 1, format: LAT5, quantity: 30, liters: '150.00' }], expected_liters: '150.00', bottled_liters: '0.00', returned_liters: '0.00',
  residual_liters: '0.00', runs: [],
}
const RUN = {
  id: 9, order_id: 41, customer: { id: 7, customer_number: 'C0007' }, tank: { id: 3, code: 'T001', sian_code: 'S1' }, lot_code: 'L26-0007',
  operation: 'TL1', labelled: false, performed_at: '2026-11-25T10:00:00+01:00', bulk_kg: '137.40', liters_obtained: '150.00', density_implied: '0.9160',
  category: 'evo', is_organic: false, certification: '', certification_name: '', residual_liters: '150.00', open: true, has_ddt: false, reversible: true,
  sign_available: true, labellable: false, labelled_at: null, performed_on: '2026-11-25', reversed_at: null,
  lines: [{ format: LAT5, units: 30, liters: '150.00', delivered_units: 0, available_units: 30 }],
}
const POLICY = { bottling_density_min: '0.9000', bottling_density_max: '0.9300', bottling_default_labelled: true, sian_reg_days: 6 }
let requests
let unexpected

// the API of a test: `routes` by "METHOD /path"; anything else is recorded as unexpected
function serve(routes) {
  requests = []
  unexpected = []
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const method = options.method || 'GET'
    const path = new URL(String(url), 'http://test').pathname.replace(/^\/api\/v1/, '')
    const body = options.body ? JSON.parse(options.body) : undefined
    requests.push({ method, path, body, headers: options.headers || {} })
    const handler = routes[`${method} ${path}`]
    if (!handler) {
      unexpected.push(`${method} ${path}`)
      return json({ detail: 'not mocked' }, 404)
    }
    const value = typeof handler === 'function' ? handler(body) : handler
    if (value instanceof Promise) return value.then(([status, answer]) => json(answer, status))
    const [status, answer] = value
    return json(answer, status)
  }))
}
const writes = (method, path) => requests.filter((request) => request.method === method && request.path === path)
// the toasts shown: through the provider (EUI) or on screen (Mantine)
const toastTexts = () => [
  ...toasts.map((toast) => [toast.title, toast.text].filter(Boolean).join(' ')),
  ...[...document.querySelectorAll('[data-toast-color]')].map((node) => node.textContent),
]
const expectToast = (text) => waitFor(() => expect(toastTexts().some((value) => value.includes(text))).toBe(true))
const show = (role) => render(
  <MemoryRouter><EuiProvider colorMode="light"><BottlingPage user={{ role, policy_roles: {} }} /></EuiProvider></MemoryRouter>,
)
const wrap = (ui) => render(<EuiProvider colorMode="light">{ui}</EuiProvider>)

beforeEach(() => {
  toasts.length = 0
  printed.length = 0
})
afterEach(() => {
  expect(unexpected).toEqual([])
  vi.unstubAllGlobals()
})

describe('BottlingPage: the lists', { timeout: 30_000 }, () => {
  it('an empty list of requests says so, never an error', async () => {
    serve({ 'GET /bottling/orders/': page([]) })
    show('office')
    expect(await screen.findByText('Nessuna richiesta')).toBeInTheDocument()
    expect(screen.queryByTestId('data-table-error')).toBeNull()
  })

  it('an empty list of DDT says so', async () => {
    serve({ 'GET /bottling/orders/': page([]), 'GET /delivery-notes/': page([]) })
    show('office')
    fireEvent.click(screen.getByTestId('bottling-tab-ddt'))
    expect(await screen.findByText('Nessun DDT')).toBeInTheDocument()
    expect(screen.queryByTestId('data-table-error')).toBeNull()
  })

  it('records a request from the tab, with the customer and 30 cans, then opens it', async () => {
    let orders = []
    serve({
      'GET /bottling/orders/': () => page(orders),
      'GET /packaging-formats/': page([LAT5, BOT025]),
      'GET /storage-tanks/': page([TANK]),
      'POST /bottling/orders/': () => {
        orders = [ORDER]
        return [201, { order: ORDER, warnings: [] }]
      },
      'GET /bottling/orders/41/': [200, ORDER],
    })
    show('office')
    await screen.findByText('Nessuna richiesta')
    fireEvent.click(screen.getByTestId('bottling-order-new'))
    const form = await screen.findByTestId('bottling-order-form')
    fireEvent.click(within(form).getByTestId('bottling-order-customer'))
    fireEvent.change(await within(form).findByTestId('bottling-order-qty-LAT5'), { target: { value: '30' } })
    expect(within(form).getByTestId('bottling-form-expected')).toHaveTextContent(/150,00 L/)
    fireEvent.click(within(form).getByTestId('bottling-order-save'))
    await waitFor(() => expect(writes('POST', '/bottling/orders/')).toHaveLength(1))
    expect(writes('POST', '/bottling/orders/')[0].body).toEqual({ customer_id: 7, lines: [{ format_id: 1, quantity: 30 }], preferred_tank_id: null, notes: '' })
    await expectToast('Richiesta n. 41 registrata.')
    expect(await screen.findByTestId('bottling-order-flyout')).toBeInTheDocument()
    expect(screen.queryByTestId('bottling-order-form')).toBeNull()
  })

  it('the administrator deletes an unused format after a confirmation', async () => {
    let formats = [LAT5, BOT025]
    serve({
      'GET /bottling/orders/': page([]),
      'GET /packaging-formats/': () => page(formats),
      'DELETE /packaging-formats/6/': () => {
        formats = [LAT5]
        return [204, null]
      },
    })
    show('admin')
    fireEvent.click(screen.getByTestId('bottling-tab-formats'))
    fireEvent.click(within(await screen.findByTestId('format-row-BOT025')).getByTestId('format-delete'))
    // the confirmation's buttons keep the subjects of EUI's confirm modal in the shared ConfirmModal
    expect(await screen.findByText('Eliminare il formato BOT025? Non è mai stato usato.')).toBeInTheDocument()
    expect(screen.getByTestId('confirmModalConfirmButton')).toHaveTextContent('Elimina')
    fireEvent.click(screen.getByTestId('confirmModalCancelButton'))
    await waitFor(() => expect(screen.queryByTestId('confirmModalConfirmButton')).toBeNull())
    expect(writes('DELETE', '/packaging-formats/6/')).toHaveLength(0)
    fireEvent.click(within(screen.getByTestId('format-row-BOT025')).getByTestId('format-delete'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(writes('DELETE', '/packaging-formats/6/')).toHaveLength(1))
    await expectToast('Formato BOT025 eliminato.')
    await waitFor(() => expect(screen.queryByTestId('format-row-BOT025')).toBeNull())
  })

  it('issues a DDT from its tab for the customer chosen: every unit of the open lots', async () => {
    serve({
      'GET /bottling/orders/': page([]),
      'GET /delivery-notes/': page([]),
      'GET /bottling/lots/': page([{ ...RUN, operation: 'TL', labelled: true, sign_available: false }]),
      'GET /delivery-notes/bulk-candidates/': [200, { results: [] }],
      'POST /delivery-notes/': [201, { note: { id: 3, year: 2026, number: 12, label: '12/2026', total_liters: '150.00', total_kg: '0.00',
        copies: ['mill', 'customer'], lines: [] }, warnings: [], closed_order_ids: [] }],
    })
    show('office')
    fireEvent.click(screen.getByTestId('bottling-tab-ddt'))
    await screen.findByText('Nessun DDT')
    fireEvent.click(screen.getByTestId('ddt-new'))
    const flyout = await screen.findByTestId('ddt-flyout')
    fireEvent.click(within(flyout).getByTestId('ddt-customer'))
    expect(await within(flyout).findByTestId('ddt-line-L26-0007-LAT5')).toHaveValue(30)
    fireEvent.click(within(flyout).getByTestId('ddt-issue'))
    expect(await within(flyout).findByTestId('ddt-issued')).toHaveTextContent('12/2026')
    expect(writes('POST', '/delivery-notes/')[0].body).toEqual({
      customer_id: 7, transport_by: 'recipient', lines: [{ kind: 'packaged', run_id: 9, format_id: 1, units: 30 }],
    })
  })
})

describe('OrderFlyout: the actions on a request', { timeout: 30_000 }, () => {
  it('cancels a request without lots with its reason, never with a short one', async () => {
    serve({
      'GET /bottling/orders/41/': [200, ORDER],
      'POST /bottling/orders/41/cancel/': [200, { ...ORDER, status: 'cancelled', cancel_reason: 'Il cliente ha cambiato idea' }],
    })
    const onChanged = vi.fn()
    wrap(<OrderFlyout orderId={41} user={{ role: 'office' }} onClose={vi.fn()} onChanged={onChanged} />)
    fireEvent.click(await screen.findByTestId('bottling-order-cancel'))
    const modal = await screen.findByTestId('bottling-order-cancel-modal')
    fireEvent.change(within(modal).getByTestId('bottling-order-cancel-reason'), { target: { value: 'Troppo' } })
    fireEvent.click(within(modal).getByTestId('bottling-order-cancel-confirm'))
    expect(writes('POST', '/bottling/orders/41/cancel/')).toHaveLength(0)
    expect(within(modal).getByTestId('bottling-order-cancel-reason')).toHaveAttribute('aria-invalid', 'true')
    fireEvent.change(within(modal).getByTestId('bottling-order-cancel-reason'), { target: { value: 'Il cliente ha cambiato idea' } })
    fireEvent.click(within(modal).getByTestId('bottling-order-cancel-confirm'))
    await waitFor(() => expect(writes('POST', '/bottling/orders/41/cancel/')).toHaveLength(1))
    const [sent] = writes('POST', '/bottling/orders/41/cancel/')
    expect(sent.body).toEqual({ reason: 'Il cliente ha cambiato idea' })
    expect(sent.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    await expectToast('Richiesta n. 41 annullata.')
    await waitFor(() => expect(screen.queryByTestId('bottling-order-cancel-modal')).toBeNull())
    expect(onChanged).toHaveBeenCalled()
  })

  it('closes a request whose lots went back', async () => {
    const closed = { ...ORDER, status: 'closed', can_edit_lines: false, runs: [{ ...RUN, open: false, residual_liters: '0.00', sign_available: false }] }
    let order = { ...closed, status: 'open' }
    serve({
      'GET /bottling/orders/41/': () => [200, order],
      'POST /bottling/orders/41/close/': () => {
        order = closed
        return [200, closed]
      },
    })
    const onChanged = vi.fn()
    wrap(<OrderFlyout orderId={41} user={{ role: 'office' }} onClose={vi.fn()} onChanged={onChanged} />)
    fireEvent.click(await screen.findByTestId('bottling-order-close'))
    await waitFor(() => expect(writes('POST', '/bottling/orders/41/close/')).toHaveLength(1))
    expect(writes('POST', '/bottling/orders/41/close/')[0].body).toEqual({})
    await expectToast('Richiesta n. 41 chiusa.')
    expect(onChanged).toHaveBeenCalled()
    await waitFor(() => expect(screen.getByTestId('bottling-order-status')).toHaveTextContent('Chiusa'))
    expect(screen.queryByTestId('bottling-order-close')).toBeNull()
  })

  it('prints the sign of a lot bottled without labels', async () => {
    serve({ 'GET /bottling/orders/41/': [200, { ...ORDER, can_edit_lines: false, runs: [RUN] }], 'GET /bottling/runs/9/sign/': [200, {}] })
    wrap(<OrderFlyout orderId={41} user={{ role: 'office' }} onClose={vi.fn()} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByTestId('bottling-run-sign'))
    await waitFor(() => expect(printed).toEqual([{ filename: 'cartello-L26-0007.pdf' }]))
  })

  it('edits the formats of a request without lots and goes back to it', async () => {
    let order = ORDER
    serve({
      'GET /bottling/orders/41/': () => [200, order],
      'GET /packaging-formats/': page([LAT5, BOT025]),
      'GET /storage-tanks/': page([TANK]),
      'PATCH /bottling/orders/41/': (body) => {
        order = { ...ORDER, lines: [...ORDER.lines, { id: 2, format: BOT025, quantity: 8, liters: '2.00' }], expected_liters: '152.00' }
        return [200, { ...order, warnings: [], body }]
      },
    })
    wrap(<OrderFlyout orderId={41} user={{ role: 'office' }} onClose={vi.fn()} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByTestId('bottling-order-edit'))
    const form = await screen.findByTestId('bottling-order-form')
    expect(await within(form).findByTestId('bottling-order-qty-LAT5')).toHaveValue(30)
    fireEvent.change(within(form).getByTestId('bottling-order-qty-BOT025'), { target: { value: '8' } })
    fireEvent.click(within(form).getByTestId('bottling-order-save'))
    await waitFor(() => expect(writes('PATCH', '/bottling/orders/41/')).toHaveLength(1))
    expect(writes('PATCH', '/bottling/orders/41/')[0].body).toEqual({
      lines: [{ format_id: 1, quantity: 30 }, { format_id: 6, quantity: 8 }], preferred_tank_id: null, notes: '',
    })
    await expectToast('Formati della richiesta n. 41 aggiornati.')
    expect(await screen.findByTestId('bottling-order-flyout')).toBeInTheDocument()
    expect(await screen.findByTestId('bottling-expected-liters')).toHaveTextContent(/152,00 L/)
  })
})

describe('RunFlyout: a double click', { timeout: 30_000 }, () => {
  it('sends the TL once', async () => {
    let release
    serve({
      'GET /admin-policy/bottling/': [200, POLICY],
      'GET /packaging-formats/': page([LAT5]),
      'GET /storage-tanks/': page([TANK]),
      'POST /bottling/orders/41/runs/': () => new Promise((resolve) => { release = resolve }),
    })
    const onSaved = vi.fn()
    wrap(<RunFlyout order={ORDER} onClose={vi.fn()} onSaved={onSaved} />)
    await screen.findByTestId('bottling-run-units-LAT5')
    await waitFor(() => expect(screen.getByTestId('bottling-run-tank')).toHaveValue('3'))
    fireEvent.change(screen.getByTestId('bottling-run-kg'), { target: { value: '137.40' } })
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    fireEvent.click(screen.getByTestId('bottling-run-save'))
    await waitFor(() => expect(writes('POST', '/bottling/orders/41/runs/')).toHaveLength(1))
    release([201, { run: { ...RUN, operation: 'TL', labelled: true }, lot_code: 'L26-0007', warnings: [] }])
    expect(await screen.findByTestId('bottling-run-lot')).toHaveTextContent('L26-0007')
    expect(writes('POST', '/bottling/orders/41/runs/')).toHaveLength(1)
    expect(onSaved).toHaveBeenCalledTimes(1)
  })
})
