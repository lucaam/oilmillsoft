import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { notifications } from '@mantine/notifications'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../test/renderUi'
import undoStore from '../../lib/undoStore'
import { earlierUndoIsBack, heldAnswer, registerEarlierUndo } from '../../test/undo'
import { DATA_CHANGED_EVENT } from '../../lib/api'

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: () => {} }),
}))
// the picker searches the customers on the server: a button that picks C0007 is enough here
vi.mock('../../ui/CustomerPicker', () => ({
  default: ({ onChange, 'data-test-subj': subj }) => <button type="button" data-test-subj={subj} onClick={() => onChange(7)}>pick</button>,
}))

import TanksPage from '../TanksPage'
import { fillOf } from '../../features/stock/TankDetailFlyout'

// the toasts on screen (notify), oldest first
const shownToasts = () => [...document.querySelectorAll('[data-toast-color]')].map((node) => ({ color: node.getAttribute('data-toast-color'), text: node.textContent }))
const expectToast = (text, color = 'green') => waitFor(() => expect(shownToasts()).toContainEqual({ color, text: expect.stringContaining(text) }))

const NORD = {
  id: 1, code: 'T001', sian_code: 'S1', name: 'Botte Nord', capacity_liters: '1200.00', current_liters: '549.98', current_kg: '503.78',
  free_liters: '650.02', fill_percent: '45.8', fill_percentage: '45.8', status: 'in_use', material: 'Acciaio', location: '', notes: '', retired_at: null,
  owners: [{ customer_id: 7, customer_number: 'C0007', kg: '500.00', liters: '545.85' }, { customer_id: null, customer_number: null, kg: '3.78', liters: '4.13' }],
  origins: [], warnings: [{ code: 'tank_multiple_owners', count: 2 }],
}
const SUD = {
  id: 2, code: 'T002', sian_code: '', name: 'Botte Sud', capacity_liters: '900.00', current_liters: '0.00', current_kg: '0.00',
  free_liters: '900.00', fill_percent: '0.0', fill_percentage: '0.0', status: 'available', material: '', location: '', notes: '',
  retired_at: '2026-10-01T08:00:00Z', owners: [], origins: [], warnings: [],
}
const tankRef = { id: 1, code: 'T001', name: 'Botte Nord', sian_code: 'S1' }
const movement = (id, kind, signed, extra = {}) => ({
  id, storage_tank: tankRef, kind, direction: signed.startsWith('-') ? -1 : 1, kg: signed.replace('-', ''), liters: '0.00', signed_kg: signed, signed_liters: signed,
  owner: { customer_id: 7, customer_number: 'C0007' }, reversed_by_id: null, reverses_id: null, reversible: false, source_action: null,
  reason: '', document_ref: '', notes: '', moved_at: `2026-11-1${id % 10}T08:00:00Z`, created_by: 'e2e.office', ...extra,
})
const MOVEMENTS = [
  movement(31, 'milling_load', '37.79', { source_action: 'change_destination' }),
  movement(32, 'return_bulk', '-10.00', { reversed_by_id: 33, document_ref: 'DDT 12' }),
  movement(33, 'reversal', '10.00', { reverses_id: 32, reason: 'Ritiro registrato due volte' }),
  movement(34, 'return_bulk', '-5.00', { reversible: true }),
]

let requests
let answers
let failLoad
let tanks
let movementCount
beforeEach(() => {
  undoStore.setLastAction(null)
  requests = []
  answers = {}
  failLoad = false
  tanks = [NORD, SUD]
  movementCount = MOVEMENTS.length
  vi.stubGlobal('fetch', vi.fn(async (input, options = {}) => {
    const url = String(input)
    const method = options.method || 'GET'
    requests.push({ url, method, body: options.body ? JSON.parse(options.body) : undefined, key: options.headers?.['Idempotency-Key'] ?? null })
    const reply = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
    if (failLoad && method === 'GET') return reply(null, 503)
    if (method !== 'GET') {
      const answer = Object.entries(answers).find(([path]) => url.includes(path))
      if (answer) return answer[1]
      return reply({}, 201)
    }
    if (url.includes('/storage-tanks/')) return reply({ results: tanks, next: null })
    if (url.includes('/tank-movements/')) return reply({ results: MOVEMENTS, count: movementCount, next: null })
    return reply({})
  }))
})

afterEach(() => {
  undoStore.setLastAction(null)
  window.localStorage.clear()
  notifications.clean()
})

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const as = (role, extra = {}) => ({ role, username: `e2e.${role}`, ...extra })
const renderPage = (user = as('admin')) => renderUi(<TanksPage user={user} />, { route: '/tanks' })
const writes = (path) => requests.filter((request) => request.method !== 'GET' && request.url.includes(path))
const reads = (path) => requests.filter((request) => request.method === 'GET' && request.url.includes(path))

async function openDetail(code = 'T001') {
  const row = await screen.findByTestId(`tanks-row-${code}`)
  fireEvent.click(within(row).getByTestId('tanks-detail-open'))
  return screen.findByTestId(`tanks-detail-${code}`)
}

describe('TanksPage', () => {
  it('lists the tanks with their fill, kilos, free litres, owners and warnings', async () => {
    renderPage()
    const nord = await screen.findByTestId('tanks-row-T001')
    expect(nord).toHaveTextContent('S1')
    expect(nord).toHaveTextContent('45,8%')
    // the fill once, with the litres in the tank (the dashboard once showed "3,4% 3,4%")
    expect(nord.textContent.match(/45,8%/g)).toHaveLength(1)
    expect(nord).toHaveTextContent('549,98 L')
    expect(nord).toHaveTextContent('503,78 kg')
    expect(nord).toHaveTextContent('650,02 L / 1200,00 L')
    expect(nord).toHaveTextContent('C0007, Frantoio')
    expect(within(nord).getByTestId('tanks-badge-multi-owner')).toHaveTextContent('2 proprietari')
    expect(within(nord).queryByTestId('tanks-badge-retired')).toBeNull()
    const sud = screen.getByTestId('tanks-row-T002')
    expect(within(sud).getByTestId('tanks-badge-retired')).toHaveTextContent('Ritirata')
    expect(screen.getByTestId('tanks-table')).not.toHaveTextContent('NaN')
    // movements are immutable: nothing to create by hand, nothing to delete. The page's actions are
    // the stock operations and the new tank; the rows of the latest movements have no button
    const tables = [screen.getByTestId('tanks-table'), screen.getByTestId('tanks-recent-movements')]
    const actions = screen.getAllByRole('button').filter((button) => !tables.some((table) => table.contains(button)))
    expect(actions.map((button) => button.textContent)).toEqual(['Ritiro', 'Travaso', 'Perdita', 'Giacenza iniziale', 'Nuova botte'])
    const recent = within(screen.getByTestId('tanks-recent-movements'))
    await recent.findByTestId('tanks-recent-row-31')
    for (const row of recent.getAllByTestId(/^tanks-recent-row-/)) expect(within(row).queryAllByRole('button')).toEqual([])
    expect(screen.queryByRole('button', { name: /elimina/i })).toBeNull()
  })

  it('reads the fill the same with numbers or with decimal strings from the API, within 0 and 100', () => {
    expect(fillOf({ ...NORD, fill_percent: 3.44 })).toBe(3.44)
    expect(fillOf({ ...NORD, fill_percent: '3.44' })).toBe(3.44)
    // the older name of the fill still reads
    expect(fillOf({ capacity_liters: '0.00', current_liters: null, fill_percentage: '130.0' })).toBe(100)
  })

  it('offers the stock operations by role: adjustments by policy, no retire for the office', async () => {
    renderPage(as('office'))
    await screen.findByTestId('tanks-row-T001')
    expect(screen.getByTestId('tanks-new')).toBeInTheDocument()
    expect(screen.getByTestId('tanks-new-withdrawal')).toBeInTheDocument()
    expect(screen.getByTestId('tanks-new-transfer')).toBeInTheDocument()
    expect(screen.queryByTestId('tanks-new-loss')).toBeNull()
    expect(screen.queryByTestId('tanks-new-opening')).toBeNull()
    const detail = await openDetail()
    expect(within(detail).queryByTestId('tanks-retire')).toBeNull()
    await within(detail).findByTestId('tanks-movement-row-34')
    expect(within(detail).queryByTestId('tanks-reverse-movement')).toBeNull()
  })

  it('lets the office adjust when the policy says so', async () => {
    renderPage(as('office', { policy_roles: { stock_adjustment_roles: 'staff' } }))
    await screen.findByTestId('tanks-row-T001')
    expect(screen.getByTestId('tanks-new-loss')).toBeInTheDocument()
    expect(screen.getByTestId('tanks-new-opening')).toBeInTheDocument()
  })

  it('keeps the latest movements as a list with chips by kind', async () => {
    renderPage()
    const recent = await screen.findByTestId('tanks-recent-movements')
    await within(recent).findByTestId('tanks-recent-row-31')
    expect(within(recent).getByTestId('tanks-recent-row-31')).toHaveTextContent('+37,79 kg')
    expect(within(recent).getByTestId('tanks-recent-row-32')).toHaveTextContent('Stornato')
    fireEvent.click(within(recent).getByTestId('data-table-chip-withdrawals'))
    await waitFor(() => expect(within(recent).queryByTestId('tanks-recent-row-31')).toBeNull())
    expect(within(recent).getByTestId('tanks-recent-row-34')).toBeInTheDocument()
    expect(within(recent).queryByTestId('tanks-recent-row-33')).toBeNull()
  })

  it('shows a tank with the stock of each owner and its movements, reversed ones marked', async () => {
    renderPage()
    const detail = await openDetail()
    expect(within(detail).getByTestId('tanks-owner-row-C0007')).toHaveTextContent('500,00 kg')
    expect(within(detail).getByTestId('tanks-owner-row-mill')).toHaveTextContent('Frantoio')
    expect(within(detail).getByTestId('tanks-owner-row-mill')).toHaveTextContent('3,78 kg')
    const movements = within(detail).getByTestId('tanks-movements')
    await within(movements).findByTestId('tanks-movement-row-32')
    expect(reads('/tank-movements/?tank=1&page=1&page_size=10')).toHaveLength(1)
    expect(within(within(movements).getByTestId('tanks-movement-row-32')).getByTestId('tanks-movement-reversed')).toHaveTextContent('Stornato')
    // a milling load is corrected by changing the destination, never reversed here
    const load = within(movements).getByTestId('tanks-movement-row-31')
    expect(within(load).getByTestId('tanks-movement-source-action')).toHaveTextContent('cambiando la destinazione')
    expect(within(load).queryByTestId('tanks-reverse-movement')).toBeNull()
    expect(within(within(movements).getByTestId('tanks-movement-row-32')).queryByTestId('tanks-reverse-movement')).toBeNull()
    expect(within(within(movements).getByTestId('tanks-movement-row-34')).getByTestId('tanks-reverse-movement')).toBeInTheDocument()
    expect(within(detail).getByTestId('tanks-detail-warnings')).toHaveTextContent('più proprietari')
  })

  // one way through the movements, the server's pages: no client pages inside a "load more"
  it('pages the movements of a tank on the server, ten at a time', async () => {
    movementCount = 25
    renderPage()
    const detail = await openDetail()
    await within(detail).findByTestId('tanks-movement-row-31')
    // the only buttons among the movements: a row's reversal and the server's pager
    const buttons = within(within(detail).getByTestId('tanks-movements')).getAllByRole('button').map((button) => button.getAttribute('data-test-subj'))
    expect(buttons.filter((subj) => subj !== 'tanks-reverse-movement')).toEqual([
      'tanks-movements-pager-previous', 'tanks-movements-pager-1', 'tanks-movements-pager-2', 'tanks-movements-pager-3', 'tanks-movements-pager-next',
    ])
    expect(within(detail).getByTestId('tanks-movements-pager-3')).toBeInTheDocument()
    expect(within(detail).queryByTestId('tanks-movements-pager-4')).toBeNull()
    fireEvent.click(within(detail).getByTestId('tanks-movements-pager-2'))
    await waitFor(() => expect(reads('/tank-movements/?tank=1&page=2&page_size=10')).toHaveLength(1))
  })

  it('names up to three owners of a tank in the list, and sums up the others', async () => {
    const owner = (n) => ({ customer_id: n, customer_number: `C000${n}`, kg: '10.00', liters: '10.92' })
    tanks = [
      { ...NORD, owners: [1, 2, 3, 4, 5].map(owner) },
      { ...SUD, owners: [1, 2, 3, 4].map(owner) },
      { ...SUD, id: 3, code: 'T003', owners: [1, 2, 3].map(owner) },
    ]
    renderPage()
    const nord = await screen.findByTestId('tanks-row-T001')
    const more = within(nord).getByTestId('tanks-owners-more')
    expect(more).toHaveTextContent(/^C0001, C0002, C0003 e altri 2$/)
    expect(nord).not.toHaveTextContent('C0004')
    // all of them on hover or focus
    fireEvent.mouseEnter(more)
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^C0001, C0002, C0003, C0004, C0005$/)
    expect(within(screen.getByTestId('tanks-row-T002')).getByTestId('tanks-owners-more')).toHaveTextContent(/^C0001, C0002, C0003 e un altro$/)
    const three = screen.getByTestId('tanks-row-T003')
    expect(three).toHaveTextContent('C0001, C0002, C0003')
    expect(within(three).queryByTestId('tanks-owners-more')).toBeNull()
  })

  it('reverses a movement only with a reason of at least 10 characters', async () => {
    answers['/tank-movements/34/reverse/'] = json({ reversal: { id: 35 }, movements: [{ id: 35 }], warnings: [] }, 201)
    renderPage()
    const detail = await openDetail()
    const row = await within(detail).findByTestId('tanks-movement-row-34')
    fireEvent.click(within(row).getByTestId('tanks-reverse-movement'))
    const modal = await screen.findByTestId('tanks-reverse-modal')
    expect(within(modal).getByTestId('tanks-reverse-summary')).toHaveTextContent('Ritiro di -5,00 kg nella botte S1 (C0007')
    fireEvent.change(within(modal).getByTestId('tanks-reverse-reason'), { target: { value: 'Errore' } })
    fireEvent.click(within(modal).getByRole('button', { name: 'Storna il movimento' }))
    await waitFor(() => expect(within(modal).getByTestId('tanks-reverse-reason')).toHaveAttribute('aria-invalid', 'true'))
    expect(writes('/reverse/')).toHaveLength(0)

    const tankReads = reads('/storage-tanks/').length
    fireEvent.change(within(modal).getByTestId('tanks-reverse-reason'), { target: { value: 'Ritiro registrato due volte' } })
    fireEvent.click(within(modal).getByRole('button', { name: 'Storna il movimento' }))
    await waitFor(() => expect(screen.queryByTestId('tanks-reverse-modal')).toBeNull())
    expect(writes('/reverse/')).toEqual([expect.objectContaining({ method: 'POST', body: { reason: 'Ritiro registrato due volte' }, key: expect.stringMatching(/^[0-9a-f-]{36}$/) })])
    await expectToast('Movimento stornato')
    await waitFor(() => expect(reads('/storage-tanks/').length).toBeGreaterThan(tankReads))
    expect(undoStore.getLastAction()).toBeNull() // a reversal has no undo
  })

  it('shows why the server refused a reversal', async () => {
    answers['/tank-movements/34/reverse/'] = json({ code: 'stock_negative', detail: 'Giacenza insufficiente.', tank_id: 1, available_kg: '2.00' }, 409)
    renderPage()
    const detail = await openDetail()
    fireEvent.click(within(await within(detail).findByTestId('tanks-movement-row-34')).getByTestId('tanks-reverse-movement'))
    const modal = await screen.findByTestId('tanks-reverse-modal')
    fireEvent.change(within(modal).getByTestId('tanks-reverse-reason'), { target: { value: 'Ritiro registrato due volte' } })
    fireEvent.click(within(modal).getByRole('button', { name: 'Storna il movimento' }))
    expect(await within(modal).findByTestId('tanks-reverse-error')).toHaveTextContent('Giacenza insufficiente: disponibili 2,00 kg.')
  })

  it('retires a tank after the confirmation (admins)', async () => {
    renderPage(as('admin'))
    const detail = await openDetail()
    fireEvent.click(within(detail).getByTestId('tanks-retire'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(writes('/storage-tanks/1/')).toHaveLength(1))
    const [patch] = writes('/storage-tanks/1/')
    expect(patch.method).toBe('PATCH')
    expect(Number.isNaN(Date.parse(patch.body.retired_at))).toBe(false)
    // a retired tank goes back in use with null
    fireEvent.click(within(screen.getByTestId('tanks-row-T002')).getByTestId('tanks-detail-open'))
    const sud = await screen.findByTestId('tanks-detail-T002')
    fireEvent.click(within(sud).getByTestId('tanks-unretire'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(writes('/storage-tanks/2/')).toHaveLength(1))
    expect(writes('/storage-tanks/2/')[0].body).toEqual({ retired_at: null })
  })

  it('records a withdrawal from the page, with the stock of the customer in each tank', async () => {
    answers['/stock/withdrawals/'] = json({ movement: { id: 40 }, balance_kg: '490.00', warnings: [{ code: 'late_registration', severity: 'info', days: 9, term_days: 6 }] }, 201)
    renderPage(as('office'))
    await screen.findByTestId('tanks-row-T001')
    fireEvent.click(screen.getByTestId('tanks-new-withdrawal'))
    const flyout = await screen.findByTestId('stock-withdrawal-flyout')
    fireEvent.click(within(flyout).getByTestId('stock-withdrawal-customer'))
    // a retired tank can still be emptied
    expect(within(flyout).getByTestId('stock-withdrawal-tank')).toHaveTextContent('S1 · Botte Nord · del cliente 500,00 kg')
    expect(within(flyout).getByTestId('stock-withdrawal-tank')).toHaveTextContent('T002 · Botte Sud · ritirata')
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-tank'), { target: { value: '1' } })
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-kg'), { target: { value: '10' } })
    expect(flyout).toHaveTextContent('Disponibili 500,00 kg')
    fireEvent.click(within(flyout).getByTestId('stock-withdrawal-save'))
    await waitFor(() => expect(screen.queryByTestId('stock-withdrawal-flyout')).toBeNull())
    expect(writes('/stock/withdrawals/')[0].body).toMatchObject({ customer_id: 7, tank_id: 1, kg: '10' })
    await expectToast('Ritiro di 10,00 kg registrato: saldo 490,00 kgRegistrazione tardiva: 9 giorni dal fatto (termine 6). Il motivo è annotato.')
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('reloads on the stock and queue events', async () => {
    renderPage()
    await screen.findByTestId('tanks-row-T001')
    const before = reads('/storage-tanks/').length
    window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'stock.updated', tank_id: 1 } }))
    await waitFor(() => expect(reads('/storage-tanks/').length).toBe(before + 1))
    window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'queue.delivered' } }))
    await waitFor(() => expect(reads('/storage-tanks/').length).toBe(before + 2))
    window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'weighings.created' } }))
    expect(reads('/storage-tanks/').length).toBe(before + 2)
  })

  it('registers the undo of a new tank only after the server created it', async () => {
    answers['/storage-tanks/'] = json({ id: 99, code: 'T099' }, 201)
    renderPage()
    await screen.findByTestId('tanks-row-T001')
    fireEvent.click(screen.getByTestId('tanks-new'))
    const flyout = await screen.findByTestId('tanks-form-flyout')
    fireEvent.change(within(flyout).getByTestId('tanks-form-code'), { target: { value: 'T099' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-sian-code'), { target: { value: 'S9' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-name'), { target: { value: 'Botte E2E' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-capacity'), { target: { value: '500' } })
    fireEvent.click(screen.getByTestId('tanks-form-save'))

    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ type: 'tank_create', page: 'tanks', undo: { endpoint: '/storage-tanks/99/', method: 'DELETE' } }))
    expect(writes('/storage-tanks/')[0].body).toMatchObject({ code: 'T099', sian_code: 'S9', capacity_liters: '500' })
    // no capacity in kg given: none sent (it is optional)
    expect(writes('/storage-tanks/')[0].body).not.toHaveProperty('capacity_kg')
  })

  // the capacity in kg of the SIAN container registry, optional, two decimals
  it('sends the capacity in kg of a new tank as a decimal with two decimals', async () => {
    answers['/storage-tanks/'] = json({ id: 99, code: 'T099' }, 201)
    renderPage()
    await screen.findByTestId('tanks-row-T001')
    expect(screen.getByTestId('tanks-capacity-kg-T001')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('tanks-new'))
    const flyout = await screen.findByTestId('tanks-form-flyout')
    fireEvent.change(within(flyout).getByTestId('tanks-form-code'), { target: { value: 'T099' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-name'), { target: { value: 'Botte E2E' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-capacity'), { target: { value: '500' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-capacity-kg'), { target: { value: '458,1' } })
    fireEvent.click(screen.getByTestId('tanks-form-save'))
    await waitFor(() => expect(writes('/storage-tanks/')).toHaveLength(1))
    expect(writes('/storage-tanks/')[0].body).toMatchObject({ code: 'T099', capacity_liters: '500', capacity_kg: '458.10' })
  })

  it('hides the undo before while a new tank is on its way, and gives it back when it is refused', async () => {
    const answer = heldAnswer()
    answers['/storage-tanks/'] = answer.promise
    registerEarlierUndo()
    renderPage()
    await screen.findByTestId('tanks-row-T001')
    fireEvent.click(screen.getByTestId('tanks-new'))
    const flyout = await screen.findByTestId('tanks-form-flyout')
    fireEvent.change(within(flyout).getByTestId('tanks-form-code'), { target: { value: 'T009' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-name'), { target: { value: 'Nuova' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-capacity'), { target: { value: '500' } })
    fireEvent.click(screen.getByTestId('tanks-form-save'))
    await waitFor(() => expect(writes('/storage-tanks/')).toHaveLength(1))
    expect(undoStore.getLastAction()).toBeNull()
    answer.send(json({ capacity_liters: ['Assicurati che questo valore sia maggiore di 0.'] }, 400))
    expect(await within(flyout).findByText(/maggiore di 0/)).toBeInTheDocument()
    expect(earlierUndoIsBack()).toBe(true)
  })

  it('registers no undo and keeps the form open when the server refuses', async () => {
    answers['/storage-tanks/'] = json({ capacity_liters: ['Assicurati che questo valore sia maggiore di 0.'] }, 400)
    renderPage()
    await screen.findByTestId('tanks-row-T001')
    fireEvent.click(screen.getByTestId('tanks-new'))
    const flyout = await screen.findByTestId('tanks-form-flyout')
    fireEvent.change(within(flyout).getByTestId('tanks-form-code'), { target: { value: 'T001' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-name'), { target: { value: 'Doppia' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-capacity'), { target: { value: '500' } })
    fireEvent.click(screen.getByTestId('tanks-form-save'))

    expect(await within(flyout).findByText(/maggiore di 0/)).toBeInTheDocument()
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('records an opening balance of the mill, or of a customer, with its litres and reason', async () => {
    answers['/stock/opening-balances/'] = json({ movement: { id: 41 }, warnings: [] }, 201)
    renderPage(as('admin'))
    await screen.findByTestId('tanks-row-T001')
    fireEvent.click(screen.getByTestId('tanks-new-opening'))
    let flyout = await screen.findByTestId('stock-opening-flyout')
    // a retired tank receives no opening balance
    expect(within(flyout).getByTestId('stock-opening-tank')).not.toHaveTextContent('T002')
    fireEvent.change(within(flyout).getByTestId('stock-opening-tank'), { target: { value: '1' } })
    fireEvent.change(within(flyout).getByTestId('stock-opening-kg'), { target: { value: '12.5' } })
    fireEvent.change(within(flyout).getByTestId('stock-opening-reason'), { target: { value: 'Giacenza di avvio' } })
    fireEvent.click(within(flyout).getByTestId('stock-opening-save'))
    await waitFor(() => expect(screen.queryByTestId('stock-opening-flyout')).toBeNull())
    expect(writes('/stock/opening-balances/')[0].body).toEqual({ tank_id: 1, customer_id: null, kg: '12.5', reason: 'Giacenza di avvio' })

    fireEvent.click(screen.getByTestId('tanks-new-opening'))
    flyout = await screen.findByTestId('stock-opening-flyout')
    fireEvent.click(within(flyout).getByTestId('stock-opening-owner-customer'))
    fireEvent.click(within(flyout).getByTestId('stock-opening-customer'))
    fireEvent.change(within(flyout).getByTestId('stock-opening-tank'), { target: { value: '1' } })
    fireEvent.change(within(flyout).getByTestId('stock-opening-kg'), { target: { value: '20' } })
    fireEvent.change(within(flyout).getByTestId('stock-opening-liters'), { target: { value: '21.8' } })
    fireEvent.change(within(flyout).getByTestId('stock-opening-reason'), { target: { value: 'Giacenza di avvio del cliente' } })
    fireEvent.click(within(flyout).getByTestId('stock-opening-save'))
    await waitFor(() => expect(writes('/stock/opening-balances/')).toHaveLength(2))
    expect(writes('/stock/opening-balances/')[1].body).toEqual({ tank_id: 1, customer_id: 7, kg: '20', liters: '21.8', reason: 'Giacenza di avvio del cliente' })

    // the category the register had for that oil, when it is known
    fireEvent.click(screen.getByTestId('tanks-new-opening'))
    flyout = await screen.findByTestId('stock-opening-flyout')
    expect(within(flyout).getByTestId('stock-opening-category')).toHaveValue('')
    expect(within(flyout).getByTestId('stock-opening-category')).toHaveTextContent('In attesa di classificazione')
    fireEvent.change(within(flyout).getByTestId('stock-opening-tank'), { target: { value: '1' } })
    fireEvent.change(within(flyout).getByTestId('stock-opening-kg'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('stock-opening-category'), { target: { value: 'evo' } })
    fireEvent.change(within(flyout).getByTestId('stock-opening-reason'), { target: { value: 'Giacenza di avvio classificata' } })
    fireEvent.click(within(flyout).getByTestId('stock-opening-save'))
    await waitFor(() => expect(writes('/stock/opening-balances/')).toHaveLength(3))
    expect(writes('/stock/opening-balances/')[2].body).toEqual({ tank_id: 1, customer_id: null, kg: '5', category: 'evo', reason: 'Giacenza di avvio classificata' })
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('sends a new tank once on a double click', async () => {
    let release
    answers['/storage-tanks/'] = new Promise((resolve) => { release = resolve })
    renderPage()
    await screen.findByTestId('tanks-row-T001')
    fireEvent.click(screen.getByTestId('tanks-new'))
    const flyout = await screen.findByTestId('tanks-form-flyout')
    fireEvent.change(within(flyout).getByTestId('tanks-form-code'), { target: { value: 'T099' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-name'), { target: { value: 'Botte E2E' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-capacity'), { target: { value: '500' } })
    fireEvent.click(screen.getByTestId('tanks-form-save'))
    fireEvent.click(screen.getByTestId('tanks-form-save'))
    release(json({ id: 99, code: 'T099' }, 201))
    await waitFor(() => expect(screen.queryByTestId('tanks-form-flyout')).toBeNull())
    expect(writes('/storage-tanks/')).toHaveLength(1)
  })

  it('asks the required fields of a new tank before sending it, and shows a refused field under it', async () => {
    answers['/storage-tanks/'] = json({ code: ['Esiste già una botte con questo codice.'] }, 400)
    renderPage()
    await screen.findByTestId('tanks-row-T001')
    fireEvent.click(screen.getByTestId('tanks-new'))
    const flyout = await screen.findByTestId('tanks-form-flyout')
    fireEvent.click(within(flyout).getByTestId('tanks-form-save'))
    expect(within(flyout).getAllByText('Campo obbligatorio.')).toHaveLength(3)
    expect(within(flyout).getByTestId('tanks-form-code')).toHaveAttribute('aria-invalid', 'true')
    expect(writes('/storage-tanks/')).toHaveLength(0)
    fireEvent.change(within(flyout).getByTestId('tanks-form-code'), { target: { value: 'T001' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-name'), { target: { value: 'Doppia' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-capacity'), { target: { value: '500' } })
    fireEvent.click(within(flyout).getByTestId('tanks-form-save'))
    expect(await within(flyout).findByText('Esiste già una botte con questo codice.')).toBeInTheDocument()
    expect(within(flyout).getByTestId('tanks-form-code')).toHaveAttribute('aria-invalid', 'true')
    expect(within(flyout).getByTestId('tanks-form-name')).not.toHaveAttribute('aria-invalid', 'true')
    expect(within(flyout).queryByTestId('tanks-form-flyout-error')).toBeNull()
  })

  it('links the manual and keeps "Convenzionale" for the tank\'s drawer, not on every row', async () => {
    const organic = { ...NORD, origins: [{ is_organic: true, certification: '', certification_name: '' }] }
    const conventional = { ...SUD, retired_at: null, origins: [{ is_organic: false, certification: '', certification_name: '' }] }
    vi.stubGlobal('fetch', vi.fn(async (input) => {
      const url = String(input)
      const reply = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body })
      if (url.includes('/storage-tanks/')) return reply({ results: [organic, conventional], next: null })
      if (url.includes('/tank-movements/')) return reply({ results: [], count: 0, next: null })
      return reply({})
    }))
    renderPage()
    expect(screen.getByTestId('page-help')).toHaveAttribute('href', expect.stringContaining('funzioni/molitura/botti/'))
    const nord = await screen.findByTestId('tanks-row-T001')
    expect(within(nord).getByTestId('stock-qualification-origin')).toHaveTextContent('BIO')
    expect(within(screen.getByTestId('tanks-row-T002')).queryByTestId('stock-qualification-2')).toBeNull()
    fireEvent.click(within(screen.getByTestId('tanks-row-T002')).getByTestId('tanks-detail-open'))
    expect(await within(await screen.findByTestId('tanks-detail-T002')).findByTestId('stock-qualification-origin')).toHaveTextContent('Convenzionale')
  })

  it('reads the tanks again from the retry of a failed load', async () => {
    failLoad = true
    renderPage()
    const retry = await screen.findByTestId('tanks-retry')
    expect(retry).toHaveTextContent('Riprova')
    failLoad = false
    fireEvent.click(retry)
    expect(await screen.findByTestId('tanks-row-T001')).toBeInTheDocument()
    expect(screen.queryByTestId('tanks-error')).toBeNull()
  })

  it('reads the movements of a tank again from the retry of a failed load', async () => {
    const answer = globalThis.fetch
    let down = true
    vi.stubGlobal('fetch', vi.fn(async (input, options) => (down && String(input).includes('/tank-movements/?tank=1')
      ? json({ detail: 'down' }, 503)
      : answer(input, options))))
    renderPage()
    const detail = await openDetail()
    expect(await within(detail).findByTestId('tanks-movements-error')).toBeInTheDocument()
    const retry = within(detail).getByTestId('tanks-movements-retry')
    expect(retry).toHaveTextContent('Riprova')
    down = false
    fireEvent.click(retry)
    expect(await within(detail).findByTestId('tanks-movement-row-31')).toBeInTheDocument()
    expect(within(detail).queryByTestId('tanks-movements-error')).toBeNull()
  })

  it('shows a failed load as an error, not as "no tanks"', async () => {
    failLoad = true
    renderPage()
    expect(await screen.findByTestId('tanks-error')).toHaveTextContent('Impossibile caricare le botti. (HTTP 503)')
    expect(screen.queryByTestId('tanks-empty')).toBeNull()
    expect(within(screen.getByTestId('tanks-table')).getByTestId('data-table-error')).toBeInTheDocument()
    expect(within(screen.getByTestId('tanks-recent-movements')).getByTestId('data-table-error')).toBeInTheDocument()
  })
})
