import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import undoStore from '../../../lib/undoStore'
import { earlierUndoIsBack, heldAnswer, registerEarlierUndo } from '../../../test/undo'
import { renderUi } from '../../../test/renderUi'
import BottlingPolicyPanel from '../BottlingPolicyPanel'
import MillLegalDataPanel from '../MillLegalDataPanel'
import OrderFormFlyout from '../OrderFormFlyout'
import StockBottlingAction from '../StockBottlingAction'

// What other pages mount: the request from the deposit (StockBottlingAction and its form), the
// policy panel of the administrative rules and the mill's legal data in the settings.
const customer = { id: 7, customer_number: 'C0007' }
const balances = [{ tank_id: 3, code: 'T001', sian_code: 'S1', balance_kg: '490.00', balance_liters: '534.93' }]
const FORMATS = [
  { id: 1, code: 'LAT5', name: 'Latta 5 L', kind: 'can', capacity_liters: '5.000', for_catering: false, is_active: true, packaged: true, max_liters: '5.00', in_use: false },
  { id: 2, code: 'BOT100', name: 'Bottiglia 1 L', kind: 'bottle', capacity_liters: '1.000', for_catering: false, is_active: true, packaged: true, max_liters: '5.00', in_use: false },
  { id: 9, code: 'LAT10', name: 'Latta 10 L', kind: 'can', capacity_liters: '10.000', for_catering: false, is_active: true, packaged: false, max_liters: '5.00', in_use: false },
]
const POLICY = {
  lot_format: 'L{yy}-{nnnn}', packaged_max_liters: '5.00', packaged_max_liters_catering: '25.00', bottling_density_min: '0.9000',
  bottling_density_max: '0.9300', bottling_autoclose: true, bottling_default_labelled: true, updated_at: null, updated_by: null,
  next_lot: { year: 2026, number: 7, code: 'L26-0007' }, sian_reg_days: 6,
}
const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const wrap = (ui) => renderUi(ui)
// the toasts on screen (notify), oldest first
const shownToasts = () => [...document.querySelectorAll('[data-toast-color]')].map((node) => ({ color: node.getAttribute('data-toast-color'), text: node.textContent }))
const expectToast = (text, color = 'green') => waitFor(() => expect(shownToasts()).toContainEqual({
  color, text: text instanceof RegExp ? expect.stringMatching(text) : expect.stringContaining(text),
}))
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

beforeEach(() => {
  undoStore.clearLastAction()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('StockBottlingAction (the request from the deposit)', () => {
  it.each(['tablet', 'forklift', 'viewer'])('is not offered to the %s', (role) => {
    stub({})
    const { container } = wrap(<StockBottlingAction customer={customer} user={{ role }} balances={balances} onChanged={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('opens the request of the customer: 30 cans of 5 L expect 150 L, the tank of the deposit, then the warnings', async () => {
    stub({
      'GET /packaging-formats/': [200, { count: 3, next: null, results: FORMATS }],
      'POST /bottling/orders/': (body) => [201, { order: { id: 41, ...body }, warnings: [{ code: 'no_stock', severity: 'info', available_kg: '0.00' }] }],
    })
    const onChanged = vi.fn()
    wrap(<StockBottlingAction customer={customer} user={{ role: 'office' }} balances={balances} onChanged={onChanged} />)
    fireEvent.click(screen.getByTestId('bottling-request-from-stock'))
    const form = await screen.findByTestId('bottling-order-form')
    expect(within(form).getByTestId('bottling-order-customer')).toHaveValue('C0007')
    // only the packaged formats are offered; the single tank of the deposit is preselected
    await within(form).findByTestId('bottling-order-qty-LAT5')
    expect(within(form).queryByTestId('bottling-order-qty-LAT10')).toBeNull()
    expect(within(form).getByTestId('bottling-order-tank')).toHaveValue('3')
    fireEvent.change(within(form).getByTestId('bottling-order-qty-LAT5'), { target: { value: '30' } })
    expect(within(form).getByTestId('bottling-form-expected')).toHaveTextContent(/150,00 L/)
    fireEvent.click(within(form).getByTestId('bottling-order-save'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    const sent = requests.find((request) => request.method === 'POST')
    expect(sent.body).toEqual({ customer_id: 7, lines: [{ format_id: 1, quantity: 30 }], preferred_tank_id: 3, notes: '' })
    expect(sent.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    await expectToast(/Richiesta n\. 41 registrata\..*deposito/)
    expect(screen.queryByTestId('bottling-order-form')).toBeNull()
  })

  it('keeps the form open with the server refusal', async () => {
    stub({
      'GET /packaging-formats/': [200, { count: 2, next: null, results: FORMATS.slice(0, 2) }],
      'POST /bottling/orders/': [400, { detail: 'Il formato LAT5 supera il limite del confezionato (5.00 L).', code: 'format_not_packaged', max_liters: '5.00' }],
    })
    wrap(<StockBottlingAction customer={customer} user={{ role: 'admin' }} balances={balances} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByTestId('bottling-request-from-stock'))
    fireEvent.change(await screen.findByTestId('bottling-order-qty-LAT5'), { target: { value: '2' } })
    fireEvent.click(screen.getByTestId('bottling-order-save'))
    expect(await screen.findByTestId('bottling-order-error')).toHaveTextContent(/supera il limite/)
    expect(screen.getByTestId('bottling-order-form')).toBeInTheDocument()
  })
})

describe('OrderFormFlyout (edit of the lines)', () => {
  it('hides the undo before while the lines are on their way, and gives it back when they are refused', async () => {
    const order = {
      id: 41, customer, preferred_tank: null, notes: '', status: 'open', can_edit_lines: true,
      lines: [{ id: 1, format: FORMATS[0], quantity: 30, liters: '150.00' }],
    }
    stub({ 'GET /packaging-formats/': [200, { count: 2, next: null, results: FORMATS.slice(0, 2) }] })
    const reads = fetch.getMockImplementation()
    const answer = heldAnswer()
    fetch.mockImplementation((url, options = {}) => (options.method === 'PATCH' ? answer.promise : reads(url, options)))
    registerEarlierUndo()
    wrap(<OrderFormFlyout order={order} onClose={vi.fn()} onSaved={vi.fn()} />)
    fireEvent.change(await screen.findByTestId('bottling-order-qty-BOT100'), { target: { value: '4' } })
    fireEvent.click(screen.getByTestId('bottling-order-save'))
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
    answer.send(json({ detail: 'La richiesta ha già un confezionamento.', code: 'order_has_runs' }, 409))
    expect(await screen.findByTestId('bottling-order-error')).toHaveTextContent(/confezionamento/)
    expect(earlierUndoIsBack()).toBe(true)
  })


  it('saves the lines of a request without TL and registers the undo only after the ok', async () => {
    const order = {
      id: 41, customer, preferred_tank: null, notes: '', status: 'open', can_edit_lines: true,
      lines: [{ id: 1, format: FORMATS[0], quantity: 30, liters: '150.00' }],
    }
    let answer = [409, { detail: 'La richiesta ha già un confezionamento.', code: 'order_has_runs' }]
    stub({
      'GET /packaging-formats/': [200, { count: 2, next: null, results: FORMATS.slice(0, 2) }],
      'PATCH /bottling/orders/41/': () => answer,
    })
    const onSaved = vi.fn()
    wrap(<OrderFormFlyout order={order} onClose={vi.fn()} onSaved={onSaved} />)
    expect(await screen.findByTestId('bottling-order-qty-LAT5')).toHaveValue(30)
    fireEvent.change(screen.getByTestId('bottling-order-qty-BOT100'), { target: { value: '4' } })
    fireEvent.click(screen.getByTestId('bottling-order-save'))
    expect(await screen.findByTestId('bottling-order-error')).toHaveTextContent(/confezionamento/)
    expect(undoStore.getLastAction()).toBeNull()
    answer = [200, { ...order, lines: [], warnings: [] }]
    fireEvent.click(screen.getByTestId('bottling-order-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(requests.filter((request) => request.method === 'PATCH').at(-1).body.lines).toEqual([{ format_id: 1, quantity: 30 }, { format_id: 2, quantity: 4 }])
    expect(undoStore.getLastAction()).toMatchObject({
      type: 'bottling_order_lines', undo: { endpoint: '/bottling/orders/41/', method: 'PATCH', body: { lines: [{ format_id: 1, quantity: 30 }], preferred_tank_id: null, notes: '' } },
    })
  })
})

describe('BottlingPolicyPanel', () => {
  it('shows the next lot, refuses a format without the year and sends only what changed', async () => {
    stub({
      'GET /admin-policy/bottling/': [200, POLICY],
      'PATCH /admin-policy/bottling/': (body) => [200, { ...POLICY, ...body, next_lot: { year: 2026, number: 7, code: 'L2026/7' } }],
    })
    const onSaved = vi.fn()
    wrap(<BottlingPolicyPanel user={{ role: 'admin' }} onSaved={onSaved} />)
    const field = await screen.findByTestId('policy-bottling-lot-format')
    expect(screen.getByTestId('policy-bottling-next-lot')).toHaveTextContent('L26-0007')
    expect(screen.getByText('Proponi le confezioni etichettate (TL)')).toBeInTheDocument()
    fireEvent.change(field, { target: { value: 'L{nnnn}' } })
    expect(screen.getByTestId('policy-bottling-next-lot')).toHaveTextContent(/nessuna anteprima/)
    expect(screen.getByText(/deve contenere l'anno/)).toBeInTheDocument()
    expect(screen.getByTestId('policy-bottling-save')).toBeDisabled()
    fireEvent.change(field, { target: { value: 'L{yyyy}/{n}' } })
    expect(screen.getByTestId('policy-bottling-next-lot')).toHaveTextContent('L2026/7')
    fireEvent.change(screen.getByTestId('policy-bottling-density-max'), { target: { value: '0.9350' } })
    fireEvent.click(screen.getByTestId('policy-bottling-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(requests.find((request) => request.method === 'PATCH').body).toEqual({ lot_format: 'L{yyyy}/{n}', bottling_density_max: '0.9350' })
    expect(screen.getByTestId('policy-bottling-saved')).toBeInTheDocument()
  })

  it('shows the field error of the server', async () => {
    stub({
      'GET /admin-policy/bottling/': [200, POLICY],
      'PATCH /admin-policy/bottling/': [400, { detail: 'Regole del confezionamento non valide.', code: 'invalid_policy',
        errors: { packaged_max_liters_catering: 'Il limite per la ristorazione non è inferiore a quello ordinario.' } }],
    })
    wrap(<BottlingPolicyPanel user={{ role: 'superuser' }} onSaved={vi.fn()} />)
    fireEvent.change(await screen.findByTestId('policy-bottling-max-catering'), { target: { value: '4' } })
    fireEvent.click(screen.getByTestId('policy-bottling-save'))
    expect(await screen.findByText(/non è inferiore a quello ordinario/)).toBeInTheDocument()
    expect(screen.getByTestId('policy-bottling-save-error')).toBeInTheDocument()
  })

  it('is read-only for the office', async () => {
    stub({ 'GET /admin-policy/bottling/': [200, POLICY] })
    wrap(<BottlingPolicyPanel user={{ role: 'office' }} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-bottling-readonly')).toBeInTheDocument()
    expect(screen.getByTestId('policy-bottling-lot-format')).toBeDisabled()
    expect(screen.queryByTestId('policy-bottling-save')).toBeNull()
  })

  it('says why it could not load, never an empty form', async () => {
    stub({ 'GET /admin-policy/bottling/': [500, { detail: 'Errore' }] })
    wrap(<BottlingPolicyPanel user={{ role: 'admin' }} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-bottling-error')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-bottling-lot-format')).toBeNull()
  })

  it('reads the rules again from the retry of a failed load', async () => {
    let answer = [500, { detail: 'Errore' }]
    stub({ 'GET /admin-policy/bottling/': () => answer })
    wrap(<BottlingPolicyPanel user={{ role: 'admin' }} onSaved={vi.fn()} />)
    const retry = await screen.findByTestId('policy-bottling-retry')
    expect(retry).toHaveTextContent('Riprova')
    answer = [200, POLICY]
    fireEvent.click(retry)
    expect(await screen.findByTestId('policy-bottling-lot-format')).toHaveValue('L{yy}-{nnnn}')
    expect(screen.queryByTestId('policy-bottling-error')).toBeNull()
    expect(requests.filter((request) => request.path === '/admin-policy/bottling/')).toHaveLength(2)
  })
})

describe('MillLegalDataPanel (the sender of the DDT)', () => {
  const SETTINGS = { mill_name: 'OilMill', legal_name: '', registered_office: '', plant_address: '', vat_number: '', tax_code: '' }

  it('is for the administrators only', () => {
    stub({})
    const { container } = wrap(<MillLegalDataPanel user={{ role: 'office' }} />)
    expect(container).toBeEmptyDOMElement()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('says what is missing, saves only the legal fields and shows the server field errors', async () => {
    let answer = (body) => [400, { vat_number: ['Partita IVA non valida: servono 11 cifre.'], ...(body ? {} : {}) }]
    stub({
      'GET /app-settings/': [200, SETTINGS],
      'PATCH /app-settings/': (body) => answer(body),
    })
    wrap(<MillLegalDataPanel user={{ role: 'admin' }} />)
    expect(await screen.findByTestId('settings-legal-missing')).toHaveTextContent(/Ragione sociale, Sede legale, Partita IVA/)
    fireEvent.change(screen.getByTestId('settings-legal-legal_name'), { target: { value: 'Frantoio Prova s.r.l.' } })
    fireEvent.change(screen.getByTestId('settings-legal-vat_number'), { target: { value: '123' } })
    fireEvent.click(screen.getByTestId('settings-legal-save'))
    expect(await screen.findByText('Partita IVA non valida: servono 11 cifre.')).toBeInTheDocument()
    answer = (body) => [200, { ...SETTINGS, ...body }]
    fireEvent.change(screen.getByTestId('settings-legal-vat_number'), { target: { value: '01234567897' } })
    fireEvent.change(screen.getByTestId('settings-legal-registered_office'), { target: { value: 'Via degli Ulivi 1, Corato' } })
    fireEvent.click(screen.getByTestId('settings-legal-save'))
    expect(await screen.findByTestId('settings-legal-saved')).toBeInTheDocument()
    expect(requests.filter((request) => request.method === 'PATCH').at(-1).body).toEqual({
      legal_name: 'Frantoio Prova s.r.l.', registered_office: 'Via degli Ulivi 1, Corato', vat_number: '01234567897',
    })
    expect(screen.queryByTestId('settings-legal-missing')).toBeNull()
  })
})
