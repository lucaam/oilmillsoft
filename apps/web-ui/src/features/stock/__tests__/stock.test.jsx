import { useState } from 'react'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { notifications } from '@mantine/notifications'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import { clickArmed, expectNoSubmit } from '../../../test/confirm'

vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: () => {} }),
}))

import undoStore from '../../../lib/undoStore'
import { earlierUndoIsBack, heldAnswer, registerEarlierUndo } from '../../../test/undo'
import { millTimeNow, millToday } from '../../../lib/format'
import MillingDestinationField from '../MillingDestinationField'
import DestinationBadge from '../DestinationBadge'
import CustomerStockPanel, { customerStockTab } from '../CustomerStockPanel'
import StockPolicyPanel from '../StockPolicyPanel'
import StockOperationFlyout from '../StockOperationFlyout'
import { isLateDate, kgText, kindGroup, mixedOrigin, parseKg, signedText, stockErrorText, tankLabel } from '../stockFormat'
import i18n from '../../../i18n'
import { ApiError } from '../../../lib/api'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
// the SIAN term the drawers read for their late hints (useSianTerm)
const SIAN_TERM = () => json({ sian_reg_days: 6 })
const wrap = (node) => renderUi(node)

// the toasts on screen (notify), oldest first
const shownToasts = () => [...document.querySelectorAll('[data-toast-color]')].map((node) => ({ color: node.getAttribute('data-toast-color'), text: node.textContent }))
const expectToast = (text, color = 'green') => waitFor(() => expect(shownToasts()).toContainEqual({ color, text: expect.stringContaining(text) }))
const as = (role, extra = {}) => ({ role, username: `e2e.${role}`, ...extra })

// the tanks as the tablet reads them (reduced, no owners) and as the staff do
const S1 = { id: 3, code: 'T001', name: 'Botte Nord', sian_code: 'S1', free_liters: '1158.75', origins: [] }
const S2 = { id: 4, code: 'T002', name: 'Botte Sud', sian_code: '', free_liters: '900.00', origins: [{ is_organic: false, certification: '' }] }
const STAFF_S1 = { ...S1, capacity_liters: '1200.00', current_liters: '41.25', current_kg: '37.79', retired_at: null, owners: [{ customer_id: 7, customer_number: 'C0007', kg: '500.00', liters: '545.85' }, { customer_id: null, customer_number: null, kg: '3.78', liters: '4.13' }], warnings: [] }
const STAFF_S2 = { ...S2, capacity_liters: '900.00', current_liters: '0.00', current_kg: '0.00', retired_at: null, owners: [], warnings: [] }

let requests
let handler
function stubFetch(next) {
  handler = next
  const fetchMock = vi.fn(async (url, options = {}) => {
    const method = options.method || 'GET'
    const body = options.body ? JSON.parse(options.body) : undefined
    requests.push({ url: String(url), method, body, key: options.headers?.['Idempotency-Key'] ?? null })
    return handler(String(url), method, body)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
const writes = (path) => requests.filter((request) => request.method !== 'GET' && request.url.includes(path))
const reads = (path) => requests.filter((request) => request.method === 'GET' && request.url.includes(path))

beforeEach(() => {
  requests = []
  undoStore.clearLastAction()
})
afterEach(() => {
  vi.unstubAllGlobals()
  undoStore.clearLastAction()
  notifications.clean()
})

describe('stock helpers', () => {
  it('format kilos with 2 decimals, signed movements and the tank label', () => {
    expect(kgText('490')).toBe('490,00 kg')
    expect(kgText(null)).toBe('—')
    expect(signedText('37.79')).toBe('+37,79 kg')
    expect(signedText('-10.00', 'L')).toBe('-10,00 L')
    expect(tankLabel({ code: 'T001', sian_code: 'S1' })).toBe('S1')
    expect(tankLabel({ code: 'T002', sian_code: '' })).toBe('T002')
  })

  it('names every movement kind and source action of the server, and files the own account under its chip', () => {
    // services/stock.py DIRECTIONS and SOURCE_ACTIONS
    const kinds = ['legacy', 'milling_load', 'molenda_unload', 'molenda_load', 'return_bulk', 'transfer_out', 'transfer_in', 'loss', 'opening_balance',
      'correction', 'reversal', 'bottling_unload', 'emptying_load', 'own_milling_load', 'purchase_load', 'sold_to_mill_unload', 'sale_unload']
    expect(kinds.filter((kind) => !i18n.exists(`stock.kinds.${kind}`, { lng: 'it' }) || !i18n.exists(`stock.kinds.${kind}`, { lng: 'en' }))).toEqual([])
    const actions = ['change_destination', 'undo_delivery', 'new_correction', 'reverse_bottling', 'reverse_finished_goods', 'reopen_milling',
      'void_oil_purchase', 'void_bulk_sale']
    expect(actions.filter((action) => !i18n.exists(`stock.source_action.${action}`, { lng: 'it' }) || !i18n.exists(`stock.source_action.${action}`, { lng: 'en' }))).toEqual([])
    expect(['own_milling_load', 'purchase_load', 'sold_to_mill_unload', 'sale_unload', 'emptying_load'].map(kindGroup))
      .toEqual(['milling', 'own_account', 'own_account', 'own_account', 'bottling'])
    expect(i18n.t('tanks.chip_own_account')).toBe('Conto proprio')
  })

  it('tells the SIAN term of the policy in the late reason, not always 6 days', () => {
    const t = i18n.t.bind(i18n)
    expect(stockErrorText(t, new ApiError('x', 400, { code: 'late_reason_required', term_days: 7 }), 'stock.withdrawal.failed'))
      .toBe('Per una data di oltre 7 giorni fa serve il motivo (da 10 a 200 caratteri).')
    expect(stockErrorText(t, new ApiError('x', 400, { code: 'late_reason_required' }), 'stock.withdrawal.failed')).toContain('oltre 6 giorni')
  })

  it('parse kilos with a comma, at most 2 decimals, and tell late dates and mixed origins apart', () => {
    expect(parseKg('10,5')).toBe('10.5')
    expect(parseKg('0')).toBeNull()
    expect(parseKg('0', { zero: true })).toBe('0')
    expect(parseKg('1.234')).toBeNull()
    expect(isLateDate('2026-11-12', '2026-11-19')).toBe(true)
    expect(isLateDate('2026-11-13', '2026-11-19')).toBe(false)
    expect(mixedOrigin([], { is_organic: true })).toBe(false)
    expect(mixedOrigin([{ is_organic: false, certification: '' }], { is_organic: true, certification: '' })).toBe(true)
    expect(mixedOrigin([{ is_organic: true, certification: 'DOP' }], { is_organic: true, certification: 'dop' })).toBe(false)
  })
})

// --- MillingDestinationField ---
const millingTicket = (batch = { id: 31, sian_mode: '', storage_tank: null }) => ({
  id: 11, queue_number: 7, status: 'milling', provenance: { is_organic: true, certification: '' }, batch,
})

function Field({ ticket, user, initial = { destination: null, tank_id: null }, onChange, ...rest }) {
  const [value, setValue] = useState(initial)
  return (
    <MillingDestinationField
      ticket={ticket}
      user={user}
      value={value}
      onChange={(next) => {
        onChange?.(next)
        setValue(next)
      }}
      {...rest}
    />
  )
}

const fieldFetch = ({ policy = { default_milling_destination: 't0b' }, policyStatus = 200 } = {}) => stubFetch((url) => {
  if (url.includes('/admin-policy/stock/')) return json(policy, policyStatus)
  if (url.includes('/storage-tanks/')) return json({ results: [S1, S2], next: null })
  return json({})
})

describe('MillingDestinationField', () => {
  it('shows the default of the policy without sending it, asks for a tank for T0B and lists the tanks with their free litres', async () => {
    fieldFetch()
    const onChange = vi.fn()
    wrap(<Field ticket={millingTicket()} user={as('tablet')} onChange={onChange} />)
    await waitFor(() => expect(screen.getByTestId('stock-destination-t0b')).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.getByTestId('stock-destination-field')).toHaveTextContent("Scegli la botte in cui va l'olio.")
    expect(onChange).not.toHaveBeenCalled() // the request says nothing: the server applies the same default

    fireEvent.click(screen.getByTestId('stock-destination-tank'))
    expect(await screen.findByTestId('stock-destination-tank-option-T002')).toHaveTextContent('liberi 900,00 L')
    fireEvent.click(screen.getByTestId('stock-destination-tank-option-T001'))
    expect(onChange).toHaveBeenLastCalledWith({ destination: 't0b', tank_id: 3 })
    expect(screen.queryByTestId('stock-destination-mixed-origin')).toBeNull()
  })

  it('warns before the server refuses when the tank holds oil of another provenance', async () => {
    fieldFetch()
    wrap(<Field ticket={millingTicket()} user={as('tablet')} initial={{ destination: 't0b', tank_id: null }} />)
    fireEvent.click(await screen.findByTestId('stock-destination-tank'))
    fireEvent.click(await screen.findByTestId('stock-destination-tank-option-T002'))
    expect(await screen.findByTestId('stock-destination-mixed-origin')).toHaveTextContent('La botte T002 contiene olio di provenienza diversa')
  })

  it('preselects the previous destination of a reopened milling without asking the policy', async () => {
    fieldFetch()
    const onChange = vi.fn()
    wrap(<Field ticket={millingTicket({ id: 31, sian_mode: 't0b', storage_tank: { id: 3, code: 'T001', sian_code: 'S1' } })} user={as('office')} onChange={onChange} />)
    await waitFor(() => expect(screen.getByTestId('stock-destination-t0b')).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.getByTestId('stock-destination-tank')).toHaveTextContent('S1')
    expect(onChange).not.toHaveBeenCalled() // the server reuses it by itself (the undo of a reopening too)
    expect(reads('/admin-policy/stock/')).toHaveLength(0)
  })

  it('reads the policy once per dialog: a poll that brings the same partita again changes nothing', async () => {
    fieldFetch()
    const { rerender } = wrap(<Field ticket={millingTicket()} user={as('tablet')} />)
    await waitFor(() => expect(screen.getByTestId('stock-destination-t0b')).toHaveAttribute('aria-pressed', 'true'))
    rerender(<Field ticket={millingTicket()} user={as('tablet')} />)
    rerender(<Field ticket={millingTicket()} user={as('tablet')} />)
    expect(screen.getByTestId('stock-destination-t0b')).toHaveAttribute('aria-pressed', 'true')
    expect(reads('/admin-policy/stock/')).toHaveLength(1)
  })

  it('reports nothing when the policy cannot be read (offline): the request stays as before', async () => {
    fieldFetch({ policyStatus: 503, policy: null })
    const onChange = vi.fn()
    wrap(<Field ticket={millingTicket()} user={as('tablet')} onChange={onChange} />)
    expect(await screen.findByTestId('stock-destination-default-unknown')).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('stock-destination-t0a'))
    expect(onChange).toHaveBeenCalledWith({ destination: 't0a', tank_id: null })
  })

  it("shows the server's refusal on the field", async () => {
    fieldFetch()
    wrap(<Field ticket={millingTicket()} user={as('tablet')} initial={{ destination: 't0a', tank_id: null }} isInvalid error="La botte è ritirata e non riceve olio." />)
    expect(await screen.findByText('La botte è ritirata e non riceve olio.')).toBeInTheDocument()
  })

  it('is not there for the forklift and the viewer', () => {
    const fetchMock = fieldFetch()
    const { container } = wrap(
      <>
        <Field ticket={millingTicket()} user={as('forklift')} />
        <Field ticket={millingTicket()} user={as('viewer')} />
      </>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

// --- DestinationBadge ---
const completedTicket = (batch, extra = {}) => ({ id: 11, queue_number: 7, status: 'completed', provenance: { is_organic: false, certification: '' }, settlement: null, batch, ...extra })

describe('DestinationBadge', () => {
  it('reads "T0A" for an older batch without a mode and "T0B · S1" for a deposit', () => {
    stubFetch(() => json({}))
    wrap(
      <>
        <DestinationBadge ticket={completedTicket({ id: 31, sian_mode: '', storage_tank: null })} user={as('viewer')} />
        <DestinationBadge ticket={completedTicket({ id: 32, sian_mode: 't0b', storage_tank: { id: 3, code: 'T001', sian_code: 'S1' } })} user={as('viewer')} />
      </>,
    )
    const [t0a, t0b] = screen.getAllByTestId('stock-destination-badge')
    expect(t0a).toHaveTextContent('T0A')
    expect(t0b).toHaveTextContent('T0B · S1')
    // the viewer cannot change it: a plain badge, not a button
    expect(t0a.tagName).not.toBe('BUTTON')
  })

  it('is clickable only for the queue operators on a completed partita', () => {
    stubFetch(() => json({}))
    const batch = { id: 31, sian_mode: 't0a', storage_tank: null }
    wrap(
      <>
        <DestinationBadge ticket={completedTicket(batch)} user={as('tablet')} />
        <DestinationBadge ticket={completedTicket(batch, { id: 12, status: 'collected' })} user={as('tablet')} />
      </>,
    )
    const [completed, collected] = screen.getAllByTestId('stock-destination-badge')
    expect(completed.tagName).toBe('BUTTON')
    expect(collected.tagName).not.toBe('BUTTON')
  })

  it('changes T0A into T0B with the PUT, then registers the opposite change as the undo', async () => {
    let putAnswers = []
    stubFetch((url, method, body) => {
      if (url.includes('/milling-batches/31/destination/') && method === 'PUT') {
        return putAnswers.shift() ?? json({ batch_id: 31, sian_mode: body.sian_mode, storage_tank: { id: 3, code: 'T001', sian_code: 'S1', name: 'Botte Nord' }, locked: false, movements: [], warnings: [] })
      }
      if (url.includes('/milling-batches/31/destination/')) return json({ batch_id: 31, ticket_id: 11, sian_mode: 't0a', storage_tank: null, locked: false, default_destination: 't0a' })
      if (url.includes('/storage-tanks/')) return json([S1, S2])
      return json({})
    })
    putAnswers = [json({ code: 'confirmation_required', detail: 'Conferma.', warnings: [{ code: 'tank_mixed_origin', severity: 'warning' }] }, 409)]
    const onChanged = vi.fn()
    wrap(<DestinationBadge ticket={completedTicket({ id: 31, sian_mode: 't0a', storage_tank: null })} user={as('tablet')} onChanged={onChanged} />)
    fireEvent.click(screen.getByTestId('stock-destination-badge'))
    const modal = await screen.findByTestId('stock-destination-modal')
    await within(modal).findByTestId('stock-destination-current')
    expect(within(modal).getByTestId('stock-destination-save')).toBeDisabled() // nothing changed yet
    fireEvent.click(within(modal).getByTestId('stock-destination-t0b'))
    fireEvent.click(within(modal).getByTestId('stock-destination-tank'))
    fireEvent.click(await screen.findByTestId('stock-destination-tank-option-T001'))
    fireEvent.click(within(modal).getByTestId('stock-destination-save'))

    // the server asks to confirm: nothing is registered, the warnings are shown
    expect(await within(modal).findByTestId('stock-destination-warnings')).toHaveTextContent('provenienza diversa')
    expect(within(modal).getByTestId('stock-destination-warning-tank_mixed_origin')).toHaveTextContent('provenienza diversa')
    expect(undoStore.getLastAction()).toBeNull()
    expect(onChanged).not.toHaveBeenCalled()
    await clickArmed(within(modal).getByTestId('stock-destination-save'))

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    expect(writes('/destination/').map((request) => request.body)).toEqual([
      { sian_mode: 't0b', tank_id: 3 },
      { sian_mode: 't0b', tank_id: 3, acknowledge: ['tank_mixed_origin'] },
    ])
    expect(undoStore.getLastAction()).toMatchObject({
      type: 'milling_destination',
      page: 'queue',
      undo: { endpoint: '/milling-batches/31/destination/', method: 'PUT', body: { sian_mode: 't0a' } },
    })
    expect(screen.queryByTestId('stock-destination-modal')).toBeNull()
  })

  it('confirms a destination only once the confirmation is armed: the second click of a double-click sends nothing', async () => {
    const answers = [json({ code: 'confirmation_required', detail: 'Conferma.', warnings: [{ code: 'tank_mixed_origin', severity: 'warning' }] }, 409)]
    stubFetch((url, method, body) => {
      if (method === 'PUT') return answers.shift() ?? json({ batch_id: 31, sian_mode: body.sian_mode, storage_tank: { id: 3, code: 'T001', sian_code: 'S1' }, locked: false, movements: [], warnings: [] })
      if (url.includes('/milling-batches/31/destination/')) return json({ batch_id: 31, ticket_id: 11, sian_mode: 't0a', storage_tank: null, locked: false, default_destination: 't0a' })
      if (url.includes('/storage-tanks/')) return json([S1, S2])
      return json({})
    })
    wrap(<DestinationBadge ticket={completedTicket({ id: 31, sian_mode: 't0a', storage_tank: null })} user={as('tablet')} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByTestId('stock-destination-badge'))
    const modal = await screen.findByTestId('stock-destination-modal')
    await within(modal).findByTestId('stock-destination-current')
    fireEvent.click(within(modal).getByTestId('stock-destination-t0b'))
    fireEvent.click(within(modal).getByTestId('stock-destination-tank'))
    fireEvent.click(await screen.findByTestId('stock-destination-tank-option-T001'))
    const save = within(modal).getByTestId('stock-destination-save')
    fireEvent.click(save)
    const notice = await within(modal).findByRole('group', { name: 'Avvisi da confermare' })
    expect(notice).toContainElement(within(modal).getByTestId('stock-destination-warning-tank_mixed_origin'))
    expect(notice).toHaveFocus()
    fireEvent.click(save) // the second half of the double-click, on the button that now confirms
    await waitFor(() => expect(save).toBeEnabled(), { timeout: 2000 })
    expect(writes('/destination/')).toHaveLength(1)
    fireEvent.click(save)
    await waitFor(() => expect(writes('/destination/')).toHaveLength(2))
    expect(writes('/destination/').map((request) => request.body.acknowledge)).toEqual([undefined, ['tank_mixed_origin']])
  })

  it('hides the undo before while a destination is on its way, and gives it back when it is refused', async () => {
    const answer = heldAnswer()
    stubFetch((url, method) => {
      if (method === 'PUT') return answer.promise
      if (url.includes('/milling-batches/31/destination/')) return json({ batch_id: 31, sian_mode: 't0b', storage_tank: { id: 3, code: 'T001', sian_code: 'S1' }, locked: false, default_destination: 't0a' })
      if (url.includes('/storage-tanks/')) return json([S1, S2])
      return json({})
    })
    registerEarlierUndo()
    wrap(<DestinationBadge ticket={completedTicket({ id: 31, sian_mode: 't0b', storage_tank: { id: 3, code: 'T001', sian_code: 'S1' } })} user={as('office')} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByTestId('stock-destination-badge'))
    const modal = await screen.findByTestId('stock-destination-modal')
    fireEvent.click(await within(modal).findByTestId('stock-destination-tank'))
    fireEvent.click(await screen.findByTestId('stock-destination-tank-option-T002'))
    fireEvent.click(within(modal).getByTestId('stock-destination-save'))
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
    answer.send(json({ code: 'tank_capacity_exceeded', detail: 'Piena.', free_liters: '12.00', tank_id: 4 }, 409))
    expect(await within(modal).findByText('La botte non ha posto: liberi 12,00 L.')).toBeInTheDocument()
    expect(earlierUndoIsBack()).toBe(true)
  })

  it('says why a locked destination cannot change and registers nothing on a refusal', async () => {
    stubFetch((url, method) => {
      if (method === 'PUT') return json({ code: 'tank_capacity_exceeded', detail: 'Piena.', free_liters: '12.00', tank_id: 4 }, 409)
      if (url.includes('/milling-batches/31/destination/')) return json({ batch_id: 31, sian_mode: 't0b', storage_tank: { id: 3, code: 'T001', sian_code: 'S1' }, locked: false, default_destination: 't0a' })
      if (url.includes('/storage-tanks/')) return json([S1, S2])
      return json({})
    })
    const onChanged = vi.fn()
    wrap(<DestinationBadge ticket={completedTicket({ id: 31, sian_mode: 't0b', storage_tank: { id: 3, code: 'T001', sian_code: 'S1' } })} user={as('office')} onChanged={onChanged} />)
    fireEvent.click(screen.getByTestId('stock-destination-badge'))
    const modal = await screen.findByTestId('stock-destination-modal')
    fireEvent.click(await within(modal).findByTestId('stock-destination-tank'))
    fireEvent.click(await screen.findByTestId('stock-destination-tank-option-T002'))
    fireEvent.click(within(modal).getByTestId('stock-destination-save'))
    expect(await within(modal).findByText('La botte non ha posto: liberi 12,00 L.')).toBeInTheDocument()
    expect(undoStore.getLastAction()).toBeNull()
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('disables the change of a locked destination', async () => {
    stubFetch((url) => {
      if (url.includes('/destination/')) return json({ batch_id: 31, sian_mode: 't0a', storage_tank: null, locked: true, default_destination: 't0a' })
      return json([S1])
    })
    wrap(<DestinationBadge ticket={completedTicket({ id: 31, sian_mode: 't0a', storage_tank: null })} user={as('office')} />)
    fireEvent.click(screen.getByTestId('stock-destination-badge'))
    expect(await screen.findByTestId('stock-destination-locked')).toBeInTheDocument()
    expect(screen.getByTestId('stock-destination-save')).toBeDisabled()
  })
})

// --- CustomerStockPanel ---
const customer = { id: 7, customer_number: 'C0007' }
const STATEMENT = {
  customer_id: 7,
  customer_number: 'C0007',
  campaign: { id: 5, label: '2026/2027', start_date: '2026-07-01', end_date: '2027-06-30' },
  tanks: [{ tank_id: 3, code: 'T001', sian_code: 'S1', opening_kg: '0.00', balance_kg: '490.00', balance_liters: '534.93' }],
  balance_kg: '490.00',
  totals: { opening_kg: '0.00', loaded_kg: '500.00', transfers_kg: '0.00', molenda_kg: '0.00', withdrawn_kg: '20.00', bottled_kg: '0.00', losses_kg: '0.00', adjustments_kg: '10.00', balance_kg: '490.00' },
  movements: [
    { id: 81, storage_tank: { id: 3, code: 'T001', sian_code: 'S1', name: 'Botte Nord' }, kind: 'milling_load', signed_kg: '500.00', running_kg: '500.00', moved_at: '2026-11-10T09:00:00+01:00', reversed_by_id: null, document_ref: '', reason: '' },
    { id: 82, storage_tank: { id: 3, code: 'T001', sian_code: 'S1', name: 'Botte Nord' }, kind: 'return_bulk', signed_kg: '-10.00', running_kg: '490.00', moved_at: '2026-11-11T09:00:00+01:00', reversed_by_id: 83, document_ref: 'DDT 12', reason: '' },
    { id: 83, storage_tank: { id: 3, code: 'T001', sian_code: 'S1', name: 'Botte Nord' }, kind: 'reversal', signed_kg: '10.00', running_kg: '500.00', moved_at: '2026-11-11T10:00:00+01:00', reversed_by_id: null, document_ref: '', reason: 'Ritiro registrato due volte' },
    { id: 84, storage_tank: { id: 3, code: 'T001', sian_code: 'S1', name: 'Botte Nord' }, kind: 'return_bulk', signed_kg: '-10.00', running_kg: '490.00', moved_at: '2026-11-12T09:00:00+01:00', reversed_by_id: null, document_ref: '', reason: '' },
  ],
}
const CAMPAIGNS = { results: [{ id: 5, label: '2026/2027', is_current: true }, { id: 4, label: '2025/2026', is_current: false }] }

describe('CustomerStockPanel', () => {
  it('adds the "Conto deposito" tab for the staff on a saved customer only', () => {
    expect(customerStockTab({ user: as('office'), customer })).toEqual({ id: 'stock', labelKey: 'stock.tab', 'data-test-subj': 'stock-tab' })
    expect(customerStockTab({ user: as('admin'), customer: { customer_number: 'C0008' } })).toBeNull()
    for (const role of ['tablet', 'forklift', 'viewer']) expect(customerStockTab({ user: as(role), customer })).toBeNull()
  })

  it('shows the balances, the statement with its running balance and the reversed rows, and the totals', async () => {
    stubFetch((url) => {
      if (url.includes('/stock-statement/')) return json(url.includes('campaign=4') ? { ...STATEMENT, campaign: { id: 4, label: '2025/2026' }, movements: [], tanks: [], balance_kg: '0.00' } : STATEMENT)
      if (url.includes('/campaigns/')) return json(CAMPAIGNS)
      return json({})
    })
    wrap(<CustomerStockPanel customer={customer} user={as('office')} />)
    expect(await screen.findByTestId('stock-balance-total')).toHaveTextContent('490,00 kg')
    expect(screen.getByTestId('stock-balance-T001')).toHaveTextContent('490,00 kg')
    expect(screen.getByTestId('stock-balance-T001')).toHaveTextContent('S1 · 534,93 L')
    expect(screen.getByTestId('stock-statement-row-81')).toHaveTextContent('+500,00 kg')
    const withdrawal = screen.getByTestId('stock-statement-row-82')
    expect(withdrawal).toHaveTextContent('Ritiro')
    expect(withdrawal).toHaveTextContent('-10,00 kg')
    expect(within(withdrawal).getByTestId('stock-statement-reversed')).toHaveTextContent('Stornato')
    expect(screen.getByTestId('stock-statement-row-83')).toHaveTextContent('Storno')
    expect(within(screen.getByTestId('stock-statement-row-84')).queryByTestId('stock-statement-reversed')).toBeNull()
    expect(screen.getByTestId('stock-statement-totals')).toHaveTextContent('Ritirato20,00 kg')
    expect(screen.getByTestId('stock-statement-totals')).toHaveTextContent('Rettifiche+10,00 kg')

    // the current campaign is the server's default; another one is asked by id
    await waitFor(() => expect(screen.getByTestId('stock-campaign')).toHaveValue('5'))
    fireEvent.change(screen.getByTestId('stock-campaign'), { target: { value: '4' } })
    await waitFor(() => expect(screen.getByTestId('stock-balance-total')).toHaveTextContent('0,00 kg'))
    expect(reads('/customers/7/stock-statement/').map((request) => request.url.split('/stock-statement/')[1])).toEqual(['', '?campaign=4'])
  })

  it('shows a failed load as an error, never as an empty deposit', async () => {
    stubFetch((url) => (url.includes('/stock-statement/') ? json({ detail: 'down' }, 500) : json(CAMPAIGNS)))
    wrap(<CustomerStockPanel customer={customer} user={as('office')} />)
    expect(await screen.findByTestId('stock-statement-error')).toBeInTheDocument()
    expect(screen.queryByTestId('stock-statement')).toBeNull()
    expect(screen.queryByTestId('stock-balance-total')).toBeNull()
  })

  it('reads the statement again from the retry of a failed load', async () => {
    let down = true
    stubFetch((url) => {
      if (url.includes('/stock-statement/')) return down ? json({ detail: 'down' }, 500) : json(STATEMENT)
      return json(CAMPAIGNS)
    })
    wrap(<CustomerStockPanel customer={customer} user={as('office')} />)
    const retry = await screen.findByTestId('stock-statement-retry')
    expect(retry).toHaveTextContent('Riprova')
    down = false
    fireEvent.click(retry)
    expect(await screen.findByTestId('stock-balance-total')).toHaveTextContent('490,00 kg')
    expect(screen.queryByTestId('stock-statement-error')).toBeNull()
    expect(reads('/stock-statement/')).toHaveLength(2)
  })

  it('opens the withdrawal with the customer and his only tank filled in, and reloads the statement after it', async () => {
    stubFetch((url, method) => {
      if (url.includes('/stock/withdrawals/') && method === 'POST') return json({ movement: { id: 90 }, balance_kg: '480.00', warnings: [] }, 201)
      if (url.includes('/stock-statement/')) return json(STATEMENT)
      if (url.includes('/campaigns/')) return json(CAMPAIGNS)
      if (url.includes('/storage-tanks/')) return json({ results: [STAFF_S1, STAFF_S2], next: null })
      return json({})
    })
    wrap(<CustomerStockPanel customer={customer} user={as('office')} />)
    fireEvent.click(await screen.findByTestId('stock-statement-withdraw'))
    const flyout = await screen.findByTestId('stock-withdrawal-flyout')
    expect(within(flyout).getByTestId('stock-withdrawal-customer')).toHaveValue('C0007')
    await waitFor(() => expect(within(flyout).getByTestId('stock-withdrawal-tank')).toHaveValue('3'))
    expect(within(flyout).getByTestId('stock-withdrawal-tank')).toHaveTextContent('del cliente 490,00 kg')
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-kg'), { target: { value: '10' } })
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-doc'), { target: { value: 'DDT 13' } })
    fireEvent.click(within(flyout).getByTestId('stock-withdrawal-save'))

    await waitFor(() => expect(screen.queryByTestId('stock-withdrawal-flyout')).toBeNull())
    const [post] = writes('/stock/withdrawals/')
    expect(post.body).toEqual({ customer_id: 7, tank_id: 3, kg: '10', occurred_at: millToday(), document_ref: 'DDT 13' })
    expect(post.key).toMatch(/^[0-9a-f-]{36}$/)
    await expectToast('Ritiro di 10,00 kg registrato: saldo 480,00 kg')
    await waitFor(() => expect(reads('/stock-statement/').length).toBeGreaterThanOrEqual(2))
  })

  it('has no withdrawal button for those who cannot move the stock', async () => {
    stubFetch((url) => (url.includes('/stock-statement/') ? json(STATEMENT) : json(CAMPAIGNS)))
    wrap(<CustomerStockPanel customer={customer} user={as('viewer')} />)
    await screen.findByTestId('stock-balance-total')
    expect(screen.queryByTestId('stock-statement-withdraw')).toBeNull()
  })
})

// --- StockOperationFlyout ---
describe('StockOperationFlyout', () => {
  const daysAgo = (days) => millToday(new Date(Date.now() - days * 86_400_000))

  it('asks a reason for a withdrawal dated more than 6 days back, and shows the stock left on a refusal', async () => {
    stubFetch(() => json({ detail: 'Giacenza insufficiente.', code: 'stock_negative', tank_id: 3, available_kg: '500.00' }, 409))
    const onSaved = vi.fn()
    wrap(<StockOperationFlyout kind="withdrawal" tanks={[STAFF_S1, STAFF_S2]} customer={customer} onClose={vi.fn()} onSaved={onSaved} />)
    const flyout = screen.getByTestId('stock-withdrawal-flyout')
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-tank'), { target: { value: '3' } })
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-kg'), { target: { value: '501' } })
    expect(within(flyout).queryByTestId('stock-withdrawal-reason')).toBeNull()
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-date'), { target: { value: daysAgo(10) } })
    expect(within(flyout).getByTestId('stock-withdrawal-reason')).toBeInTheDocument()

    fireEvent.click(within(flyout).getByTestId('stock-withdrawal-save'))
    expect(await within(flyout).findByText('Il motivo va da 10 a 200 caratteri.')).toBeInTheDocument()
    expect(writes('/stock/withdrawals/')).toHaveLength(0)

    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-reason'), { target: { value: 'DDT trovato in ritardo' } })
    fireEvent.click(within(flyout).getByTestId('stock-withdrawal-save'))
    expect(await within(flyout).findByTestId('stock-withdrawal-error')).toHaveTextContent('Giacenza insufficiente: disponibili 500,00 kg.')
    expect(within(flyout).getByTestId('stock-withdrawal-error')).toHaveAttribute('data-code', 'stock_negative')
    expect(writes('/stock/withdrawals/')[0].body).toMatchObject({ kg: '501', occurred_at: daysAgo(10), reason: 'DDT trovato in ritardo' })
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('sends the time of a withdrawal when given, never a time of today later than now, and tells an invalid date', async () => {
    const answers = [json({ detail: 'occurred_at: una data.', code: 'invalid_date', field: 'occurred_at' }, 400)]
    stubFetch((url) => (url.includes('/admin-policy/stock/') ? SIAN_TERM()
      : answers.shift() ?? json({ movement: { id: 93 }, balance_kg: '480.00', warnings: [] }, 201)))
    const onSaved = vi.fn()
    wrap(<StockOperationFlyout kind="withdrawal" tanks={[STAFF_S1, STAFF_S2]} customer={customer} onClose={vi.fn()} onSaved={onSaved} />)
    const flyout = screen.getByTestId('stock-withdrawal-flyout')
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-tank'), { target: { value: '3' } })
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-kg'), { target: { value: '10' } })
    // today, one minute from now: refused here (the server refuses a future moment)
    const later = new Date(Date.now() + 2 * 60_000)
    if (millToday(later) === millToday()) {
      fireEvent.change(within(flyout).getByTestId('stock-withdrawal-time'), { target: { value: millTimeNow(later) } })
      expect(within(flyout).getByText("L'ora di oggi non può essere successiva a adesso.")).toBeInTheDocument()
      fireEvent.click(within(flyout).getByTestId('stock-withdrawal-save'))
      await new Promise((resolve) => { setTimeout(resolve, 0) })
      expect(writes('/stock/withdrawals/')).toHaveLength(0)
    }
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-date'), { target: { value: daysAgo(2) } })
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-time'), { target: { value: '17:45' } })
    fireEvent.click(within(flyout).getByTestId('stock-withdrawal-save'))
    expect(await within(flyout).findByTestId('stock-withdrawal-error')).toHaveAttribute('data-code', 'invalid_date')
    expect(writes('/stock/withdrawals/')[0].body).toMatchObject({ kg: '10', occurred_at: `${daysAgo(2)}T17:45` })
    // without a time: the day alone (the server dates a past day at its end)
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-time'), { target: { value: '' } })
    fireEvent.click(within(flyout).getByTestId('stock-withdrawal-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(writes('/stock/withdrawals/')[1].body.occurred_at).toBe(daysAgo(2))
  })

  it('confirms the warnings of a transfer and sends them as acknowledge, with a new key', async () => {
    const answers = [json({ code: 'confirmation_required', detail: 'Conferma.', warnings: [{ code: 'tank_mixed_origin', severity: 'warning' }, { code: 'tank_multiple_owners', severity: 'info' }] }, 409)]
    stubFetch((url) => (url.includes('/admin-policy/stock/') ? SIAN_TERM() : answers.shift() ?? json({ movements: [{ id: 91 }, { id: 92 }], warnings: [] }, 201)))
    const onSaved = vi.fn()
    wrap(<StockOperationFlyout kind="transfer" tanks={[STAFF_S1, STAFF_S2]} onClose={vi.fn()} onSaved={onSaved} />)
    const flyout = screen.getByTestId('stock-transfer-flyout')
    fireEvent.change(within(flyout).getByTestId('stock-transfer-from'), { target: { value: '3' } })
    // the owners of the source tank, with their stock
    expect(within(flyout).getByTestId('stock-transfer-owner')).toHaveTextContent('C0007 · 500,00 kg')
    expect(within(flyout).getByTestId('stock-transfer-owner')).toHaveTextContent('Frantoio · 3,78 kg')
    fireEvent.change(within(flyout).getByTestId('stock-transfer-owner'), { target: { value: '7' } })
    fireEvent.change(within(flyout).getByTestId('stock-transfer-to'), { target: { value: '4' } })
    fireEvent.change(within(flyout).getByTestId('stock-transfer-kg'), { target: { value: '5.5' } })
    fireEvent.change(within(flyout).getByTestId('stock-transfer-reason'), { target: { value: 'Pulizia della botte' } })
    fireEvent.click(within(flyout).getByTestId('stock-transfer-save'))

    expect(await within(flyout).findByTestId('stock-transfer-warnings')).toHaveTextContent('provenienza diversa')
    expect(within(flyout).getByTestId('stock-transfer-warning-tank_mixed_origin')).toHaveTextContent('provenienza diversa')
    expect(within(flyout).getByTestId('stock-transfer-warning-tank_multiple_owners')).toBeInTheDocument()
    expect(onSaved).not.toHaveBeenCalled()
    await clickArmed(within(flyout).getByTestId('stock-transfer-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    const [first, second] = writes('/stock/transfers/')
    expect(first.body).toEqual({ from_tank_id: 3, to_tank_id: 4, customer_id: 7, kg: '5.5', reason: 'Pulizia della botte' })
    expect(second.body).toEqual({ ...first.body, acknowledge: ['tank_mixed_origin'] })
    expect(second.key).not.toBe(first.key)
  })

  it('sends no acknowledge on a double-click of «Travasa» nor on Enter: only the armed button confirms the mix', async () => {
    const answers = [json({ code: 'confirmation_required', detail: 'Conferma.', warnings: [{ code: 'tank_mixed_origin', severity: 'warning' }] }, 409)]
    stubFetch((url) => (url.includes('/admin-policy/stock/') ? SIAN_TERM() : answers.shift() ?? json({ movements: [{ id: 91 }, { id: 92 }], warnings: [] }, 201)))
    const onSaved = vi.fn()
    wrap(<StockOperationFlyout kind="transfer" tanks={[STAFF_S1, STAFF_S2]} onClose={vi.fn()} onSaved={onSaved} />)
    const flyout = screen.getByTestId('stock-transfer-flyout')
    fireEvent.change(within(flyout).getByTestId('stock-transfer-from'), { target: { value: '3' } })
    fireEvent.change(within(flyout).getByTestId('stock-transfer-owner'), { target: { value: '7' } })
    fireEvent.change(within(flyout).getByTestId('stock-transfer-to'), { target: { value: '4' } })
    fireEvent.change(within(flyout).getByTestId('stock-transfer-kg'), { target: { value: '5.5' } })
    fireEvent.change(within(flyout).getByTestId('stock-transfer-reason'), { target: { value: 'Pulizia della botte' } })
    const save = within(flyout).getByTestId('stock-transfer-save')
    fireEvent.click(save)
    const notice = await within(flyout).findByRole('group', { name: 'Avvisi da confermare' })
    expect(notice).toBe(within(flyout).getByTestId('stock-transfer-confirmation'))
    expect(notice).toHaveFocus()
    expect(save).toBeDisabled()
    expectNoSubmit(save)
    fireEvent.click(save) // the second half of the double-click, on «Conferma e registra»
    fireEvent.submit(within(flyout).getByTestId('stock-transfer-kg').closest('form')) // an Enter in a field
    await waitFor(() => expect(save).toBeEnabled(), { timeout: 2000 })
    expect(writes('/stock/transfers/')).toHaveLength(1)
    expect(notice).toHaveFocus()
    fireEvent.submit(within(flyout).getByTestId('stock-transfer-kg').closest('form')) // Enter never confirms
    expect(writes('/stock/transfers/')).toHaveLength(1)
    fireEvent.click(save)
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(writes('/stock/transfers/').map((request) => request.body.acknowledge)).toEqual([undefined, ['tank_mixed_origin']])
  })

  it('sends a withdrawal once on a double click, with one Idempotency-Key', async () => {
    let release
    stubFetch((url) => (url.includes('/admin-policy/stock/') ? SIAN_TERM() : new Promise((resolve) => { release = resolve })))
    const onSaved = vi.fn()
    wrap(<StockOperationFlyout kind="withdrawal" tanks={[STAFF_S1, STAFF_S2]} customer={customer} onClose={vi.fn()} onSaved={onSaved} />)
    const flyout = screen.getByTestId('stock-withdrawal-flyout')
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-tank'), { target: { value: '3' } })
    fireEvent.change(within(flyout).getByTestId('stock-withdrawal-kg'), { target: { value: '10' } })
    fireEvent.click(within(flyout).getByTestId('stock-withdrawal-save'))
    fireEvent.click(within(flyout).getByTestId('stock-withdrawal-save'))
    await waitFor(() => expect(writes('/stock/withdrawals/')).toHaveLength(1))
    release(json({ movement: { id: 94 }, balance_kg: '490.00', warnings: [] }, 201))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(writes('/stock/withdrawals/')).toHaveLength(1)
  })

  it("records a loss of the mill's oil with its reason", async () => {
    stubFetch(() => json({ movement: { id: 93 }, warnings: [] }, 201))
    wrap(<StockOperationFlyout kind="loss" tanks={[STAFF_S1]} onClose={vi.fn()} onSaved={vi.fn()} />)
    const flyout = screen.getByTestId('stock-loss-flyout')
    fireEvent.change(within(flyout).getByTestId('stock-loss-tank'), { target: { value: '3' } })
    fireEvent.change(within(flyout).getByTestId('stock-loss-owner'), { target: { value: 'mill' } })
    fireEvent.change(within(flyout).getByTestId('stock-loss-kg'), { target: { value: '1.5' } })
    fireEvent.change(within(flyout).getByTestId('stock-loss-reason'), { target: { value: 'Perdita dal rubinetto' } })
    fireEvent.click(within(flyout).getByTestId('stock-loss-save'))
    await waitFor(() => expect(writes('/stock/losses/')).toHaveLength(1))
    expect(writes('/stock/losses/')[0].body).toEqual({ tank_id: 3, customer_id: null, kg: '1.5', reason: 'Perdita dal rubinetto' })
  })
})

// --- StockPolicyPanel ---
const POLICY = { default_milling_destination: 't0a', multi_owner_tank_policy: 'warn', mixed_origin_tank_policy: 'confirm', stock_adjustment_roles: 'admins', molenda_tank_required: false, updated_at: '2026-11-18T10:00:00+01:00', updated_by: 'e2e.admin' }

describe('StockPolicyPanel', () => {
  it('saves only what the admin changed and tells the page', async () => {
    stubFetch((url, method, body) => (method === 'PATCH' ? json({ ...POLICY, ...body, updated_by: 'e2e.admin' }) : json(POLICY)))
    const onSaved = vi.fn()
    wrap(<StockPolicyPanel user={as('admin')} onSaved={onSaved} />)
    await waitFor(() => expect(screen.getByTestId('policy-stock-multi-owner')).toHaveValue('warn'))
    expect(screen.getByTestId('policy-stock-save')).toBeDisabled()
    fireEvent.change(screen.getByTestId('policy-stock-multi-owner'), { target: { value: 'block' } })
    fireEvent.click(screen.getByTestId('policy-stock-molenda-tank'))
    fireEvent.click(screen.getByTestId('policy-stock-save'))
    expect(await screen.findByTestId('policy-stock-saved')).toBeInTheDocument()
    expect(writes('/admin-policy/stock/').map((request) => request.body)).toEqual([{ multi_owner_tank_policy: 'block', molenda_tank_required: true }])
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('policy-stock-save')).toBeDisabled()
  })

  it('sets the policy of the tanks with oil of another origin (confirm or only warn)', async () => {
    stubFetch((url, method, body) => (method === 'PATCH' ? json({ ...POLICY, ...body }) : json(POLICY)))
    wrap(<StockPolicyPanel user={as('admin')} onSaved={vi.fn()} />)
    const select = await screen.findByTestId('policy-stock-mixed-origin')
    await waitFor(() => expect(select).toHaveValue('confirm'))
    expect([...select.querySelectorAll('option')].map((option) => option.textContent)).toEqual(['Chiedi conferma', 'Avvisa soltanto'])
    fireEvent.change(select, { target: { value: 'warn' } })
    fireEvent.click(screen.getByTestId('policy-stock-save'))
    expect(await screen.findByTestId('policy-stock-saved')).toBeInTheDocument()
    expect(writes('/admin-policy/stock/').map((request) => request.body)).toEqual([{ mixed_origin_tank_policy: 'warn' }])
  })

  it('shows the field errors of an invalid policy and does not tell the page', async () => {
    stubFetch((url, method) => (method === 'PATCH'
      ? json({ detail: 'Regole non valide.', code: 'invalid_policy', errors: { stock_adjustment_roles: 'Valore non ammesso.' } }, 400)
      : json(POLICY)))
    const onSaved = vi.fn()
    wrap(<StockPolicyPanel user={as('superuser')} onSaved={onSaved} />)
    await waitFor(() => expect(screen.getByTestId('policy-stock-adjust-roles')).toHaveValue('admins'))
    fireEvent.change(screen.getByTestId('policy-stock-adjust-roles'), { target: { value: 'staff' } })
    fireEvent.click(screen.getByTestId('policy-stock-save'))
    expect(await screen.findByText('Valore non ammesso.')).toBeInTheDocument()
    expect(screen.getByTestId('policy-stock-save-error')).toBeInTheDocument()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('is read-only for the office', async () => {
    stubFetch(() => json(POLICY))
    wrap(<StockPolicyPanel user={as('office')} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-stock-readonly')).toBeInTheDocument()
    expect(screen.getByTestId('policy-stock-default-destination')).toBeDisabled()
    expect(screen.getByTestId('policy-stock-molenda-tank')).toBeDisabled()
    expect(screen.queryByTestId('policy-stock-save')).toBeNull()
  })

  it('shows a failed load as an error with a retry', async () => {
    stubFetch(() => json({ detail: 'down' }, 503))
    wrap(<StockPolicyPanel user={as('admin')} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-stock-error')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-stock-save')).toBeNull()
  })

  it('reads the policy again from the retry of a failed load', async () => {
    let down = true
    stubFetch(() => (down ? json({ detail: 'down' }, 503) : json(POLICY)))
    wrap(<StockPolicyPanel user={as('admin')} onSaved={vi.fn()} />)
    const retry = await screen.findByTestId('policy-stock-retry')
    expect(retry).toHaveTextContent('Riprova')
    down = false
    fireEvent.click(retry)
    await waitFor(() => expect(screen.getByTestId('policy-stock-multi-owner')).toHaveValue('warn'))
    expect(screen.queryByTestId('policy-stock-error')).toBeNull()
    expect(reads('/admin-policy/stock/')).toHaveLength(2)
  })
})
