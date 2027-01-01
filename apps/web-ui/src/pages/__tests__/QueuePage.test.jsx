import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import UiProvider from '../../ui/UiProvider'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TOUCH_MODE_STORAGE_KEY } from '../../hooks/useLayoutMode'
import undoStore from '../../lib/undoStore'
import { ConnectivityProvider } from '../../offline/ConnectivityProvider'
import { resetNetworkForTests } from '../../offline/network'
import { resetOilSettingsForTests } from '../../features/oil/oilSettings'

// the focus target a staff notification sets (staffEvents.queueLink): null unless a test sets it;
// the toasts are read on screen
const { notification } = vi.hoisted(() => ({ notification: { focusTarget: null, clearFocusTarget: null } }))
vi.mock('../../notifications/NotificationProvider', async () => {
  const { addToast } = await import('../../test/toasts')
  return {
    useNotificationContext: () => ({
      addToast,
      focusTarget: notification.focusTarget,
      clearFocusTarget: notification.clearFocusTarget,
    }),
  }
})

// The guards the queue asks before "collected" and "milling" (fase-2-pagamenti-e-limiti.md
// §2.8 and R1), replaced here to check what the page does with their answers.
const { pickup, millingStart, slotProps } = vi.hoisted(() => ({
  pickup: { beforePickup: vi.fn(), afterPickup: vi.fn(), element: null },
  millingStart: { beforeStart: vi.fn(), onStartRefused: vi.fn(), element: null },
  slotProps: { correction: [], destination: [] },
}))
vi.mock('../../features/credits/usePickupGuard', () => ({ default: () => pickup }))
vi.mock('../../features/compliance/useMillingStartGuard', () => ({ default: () => millingStart }))
// The wave E slots of the board (amministrazione-sian-pacchetti.md §2 E0), replaced by markers
// that record their props: where they are mounted and what they get.
vi.mock('../../features/compliance/OilCorrectionAction', () => ({
  default: (props) => {
    slotProps.correction.push(props)
    return <span data-test-subj="slot-oil-correction">{props.ticket.id}</span>
  },
}))
vi.mock('../../features/stock/DestinationBadge', () => ({
  default: (props) => {
    slotProps.destination.push(props)
    return <span data-test-subj="slot-destination-badge">{props.ticket.id}</span>
  },
}))
vi.mock('../../features/stock/MillingDestinationField', () => ({
  default: ({ value, onChange, isInvalid, error }) => (
    <div data-test-subj="slot-destination-field" data-value={JSON.stringify(value)}>
      <button type="button" data-test-subj="slot-destination-t0b" onClick={() => onChange({ destination: 't0b', tank_id: 3 })}>T0B</button>
      {isInvalid && <span data-test-subj="slot-destination-error">{error}</span>}
    </div>
  ),
}))

// The customer picker reads the customers from the API: a button that picks customer 22 stands
// for it.
vi.mock('../../ui/CustomerPicker', () => ({
  default: ({ onChange, error, 'data-test-subj': subj }) => <><button type="button" data-test-subj={subj} onClick={() => onChange(22)}>pick</button>{error}</>,
}))

import QueuePage from '../QueuePage'
import { clearToasts, findToast } from '../../test/toasts'

const USER = { id: 4, role: 'office', username: 'e2e.office' }
const TRANSITIONS = {
  registered: ['accepted', 'queued'],
  accepted: ['registered', 'queued'],
  queued: ['milling'],
  milling: ['queued', 'completed'],
  completed: ['milling', 'collected'],
  collected: ['completed'],
}
const customer = (number) => ({ id: Number(number.slice(1)), customer_number: number, full_name: `Cliente ${number}`, email: '', mobile: '' })
const ticket = (id, number, status, code, extra = {}) => ({
  id, queue_number: number, position: number, status, olives_kg: '333.50', customer: customer(code), allowed_transitions: TRANSITIONS[status], batch: null, weighings: [], ...extra,
})
const board = () => [
  ticket(11, 7, 'completed', 'C0021', {
    batch: { id: 31, version: 2, oil_liters: '41.25', oil_kg: '37.79', oil_measured_unit: 'l', yield_percent: '11.33', oil_yield_l_per_kg: '0.124', started_at: '2026-11-12T08:00:00+01:00', completed_at: '2026-11-12T09:00:00+01:00' },
  }),
  ticket(12, 8, 'queued', 'C0022'),
  ticket(13, 9, 'milling', 'C0023', { batch: { id: 33, version: 1, oil_liters: null, started_at: '2026-11-13T09:00:00+01:00' } }),
  ticket(14, 4, 'collected', 'C0024', { batch: { id: 34, version: 3, oil_liters: '29.70', oil_kg: '27.21', oil_measured_unit: 'l' } }),
]

let tickets
let capacity
let statusRequests
let failStatus
let failQueue
// held: the queue's reads wait for it (a slow read after an answer)
let queueGate
let archived
let advanceRequests
let failInsights
// answers of set-status before the normal one: [{ status, body }], one per request
let statusAnswers
// a promise the enqueue's answer waits for (null: it answers at once), and its answer (null: a new partita)
let enqueueUntil
let enqueueAnswer
// the same for advance-queue and for the PATCH of a milling's oil ("Modifica litri")
let advanceAnswers
let batchAnswers
// the suggestions of the "Aggiungi partita" flyout, the weighings of a partita by id, the writes
// of the enqueues and removals
let suggestions
let weighingRows
let writes
// the active processing lines (GET /processing-lines/?active=true)
let lines
// the mill's rule for a delivery that may join a partita in the queue (GET /app-settings/)
let joinMode
const reply = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })

beforeEach(() => {
  resetOilSettingsForTests()
  undoStore.clearLastAction()
  window.localStorage.clear()
  tickets = board()
  capacity = 2
  statusRequests = []
  failStatus = null
  failQueue = false
  queueGate = null
  archived = []
  advanceRequests = []
  failInsights = false
  statusAnswers = []
  enqueueUntil = null
  enqueueAnswer = null
  advanceAnswers = []
  batchAnswers = []
  suggestions = []
  weighingRows = {}
  writes = []
  lines = []
  joinMode = 'same_day'
  clearToasts()
  notification.focusTarget = null
  // a stable function, as the provider's useCallback
  notification.clearFocusTarget = vi.fn()
  slotProps.correction = []
  slotProps.destination = []
  pickup.beforePickup.mockReset().mockResolvedValue({ proceed: true })
  pickup.afterPickup.mockReset()
  millingStart.beforeStart.mockReset().mockResolvedValue({ proceed: true })
  millingStart.onStartRefused.mockReset().mockResolvedValue({ retry: false })
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const transition = /\/queue-tickets\/(\d+)\/set-status\/$/.exec(url)
    if (transition) {
      statusRequests.push({ id: Number(transition[1]), body: JSON.parse(options.body), key: options.headers?.['Idempotency-Key'] ?? null })
      if (statusAnswers.length > 0) {
        const answer = statusAnswers.shift()
        if (answer.until) await answer.until
        return reply(answer.body, answer.status)
      }
      if (failStatus) return reply({ detail: 'boom' }, failStatus)
      return reply({ status: JSON.parse(options.body).status, ticket_id: Number(transition[1]), event_id: 501, already_applied: false, warnings: [{ code: 'open_balance' }] })
    }
    if (url.includes('/advance-queue/')) {
      advanceRequests.push(JSON.parse(options.body))
      if (advanceAnswers.length > 0) {
        const answer = advanceAnswers.shift()
        return reply(answer.body, answer.status)
      }
      return reply({ completed_id: null, started_queue_numbers: [] })
    }
    if (/\/milling-batches\/\d+\/$/.test(url) && options.method === 'PATCH' && batchAnswers.length > 0) {
      const answer = batchAnswers.shift()
      if (answer.until) await answer.until
      return reply(answer.body, answer.status)
    }
    if (/\/queue-tickets\/(\d+)\/remove\/$/.test(url) || /\/enqueue-(weighings|customer)\/$/.test(url)) {
      writes.push({ path: url.replace(/^.*\/api\/v1/, ''), method: options.method, body: options.body ? JSON.parse(options.body) : null })
      if (enqueueUntil) await enqueueUntil
      if (url.endsWith('/remove/')) return reply({ event_id: 601 })
      if (enqueueAnswer) return reply(enqueueAnswer.body, enqueueAnswer.status)
      return reply({ ticket_id: 50, queue_number: 15, event_id: 701, already_applied: false }, 201)
    }
    const weighing = /\/weighings\/(\d+)\/$/.exec(url)
    if (weighing) return weighingRows[weighing[1]] ? reply(weighingRows[weighing[1]]) : reply({ detail: 'Non trovato.' }, 404)
    if (url.includes('scope=active')) {
      if (queueGate) await queueGate
      return failQueue ? reply({ detail: 'down' }, 500) : reply(tickets)
    }
    if (url.includes('scope=archived')) return reply(archived)
    if (url.includes('/suggestions/')) return reply(suggestions)
    if (url.includes('/processing-lines/?active=true')) return reply(lines)
    if (url.includes('/transitions/')) return reply({ transitions: TRANSITIONS, removable: ['registered', 'accepted', 'queued'] })
    if (url.includes('/operations/insights/') && failInsights) return reply({ detail: 'down' }, 500)
    if (url.includes('/operations/insights/')) {
      return reply({ kpis: { avg_milling_minutes: 50 }, queue_snapshot: { milling_capacity: capacity, free_milling_slots: 1 }, predictions: [
        // a partita in milling has its real start
        { ticket_id: 13, queue_number: 9, status: 'milling', estimated_wait_minutes: 0, estimated_start_at: '2026-11-13T09:00:00+01:00', estimated_end_at: '2026-11-13T09:55:00+01:00' },
        { ticket_id: 12, queue_number: 8, status: 'queued', estimated_wait_minutes: 40, estimated_start_at: '2026-11-13T10:40:00+01:00', estimated_end_at: '2026-11-13T11:30:00+01:00' },
      ] })
    }
    if (url.includes('/app-settings/')) return reply({ oil_density_kg_per_l: '0.9160', expected_yield_percent: null, partita_join_mode: joinMode })
    if (url.includes('/auth/state/')) return reply({ authenticated: true, user: USER })
    return reply({})
  }))
})

afterEach(() => {
  vi.clearAllMocks()
  undoStore.clearLastAction()
})

async function renderQueue(user = USER) {
  render(
    <UiProvider env="test">
      <ConnectivityProvider user={user}>
        <QueuePage user={user} />
      </ConnectivityProvider>
    </UiProvider>,
  )
  await screen.findAllByTestId('queue-ticket-card')
  const lane = (name) => screen.getByTestId(`queue-lane-${name}`)
  const card = (code) => screen.getAllByTestId('queue-ticket-card').find((item) => item.textContent.includes(code))
  return { lane, card }
}

describe('QueuePage board', () => {
  it('puts each partita in its lane with the counts and the capacity, one primary action per card', async () => {
    const { lane, card } = await renderQueue()
    const codes = (name) => within(lane(name)).queryAllByTestId('queue-ticket-card').map((item) => item.textContent.match(/C00\d\d/)[0])
    expect(codes('queued')).toEqual(['C0022'])
    expect(codes('milling')).toEqual(['C0023'])
    expect(codes('completed')).toEqual(['C0021'])
    for (const [name, count] of [['queued', '1'], ['milling', '1'], ['completed', '1'], ['collected', '1']]) {
      expect(screen.getByTestId(`queue-lane-count-${name}`)).toHaveTextContent(count)
    }
    expect(screen.getByTestId('queue-capacity')).toHaveTextContent('Capienza 1/2')
    // the collected lane is closed by default
    expect(codes('collected')).toEqual([])
    fireEvent.click(screen.getByTestId('queue-lane-toggle-collected'))
    expect(codes('collected')).toEqual(['C0024'])

    const primaries = (item) => within(item).queryAllByTestId(/^queue-action-/)
    expect(primaries(card('C0022')).map((node) => node.getAttribute('data-test-subj'))).toEqual(['queue-action-milling'])
    expect(primaries(card('C0023')).map((node) => node.getAttribute('data-test-subj'))).toEqual(['queue-action-completed'])
    expect(primaries(card('C0021')).map((node) => node.getAttribute('data-test-subj'))).toEqual(['queue-action-collected'])
    expect(primaries(card('C0024'))).toEqual([])
    expect(within(card('C0021')).getByTestId('queue-batch-oil')).toHaveTextContent('41,25 L · 37,79 kg · resa 11,33%')
    expect(within(card('C0022')).getByText(/avvio stimato/)).toBeInTheDocument()

    // the other moves of the server are in the menu
    fireEvent.click(within(card('C0021')).getByTestId('queue-card-menu'))
    expect(await screen.findByTestId('queue-menu-milling')).toHaveTextContent('Riapri molitura')
    expect(screen.getByTestId('queue-menu-edit-oil')).toBeInTheDocument()
    expect(screen.queryByTestId('queue-menu-remove')).toBeNull() // milled: it cannot leave the queue
  })

  it('never says "live" while the device is offline', async () => {
    act(() => resetNetworkForTests({ realtime: 'live' }))
    await renderQueue()
    const badge = screen.getByTestId('queue-realtime')
    expect(badge).toHaveTextContent('In tempo reale')
    act(() => resetNetworkForTests({ realtime: 'live', browserOnline: false }))
    await waitFor(() => expect(badge).toHaveTextContent('Aggiornamenti sospesi'))
    expect(badge).toHaveAttribute('data-updates', 'offline')
    act(() => resetNetworkForTests({ realtime: 'polling' }))
    await waitFor(() => expect(badge).toHaveTextContent('Aggiornamento ogni 30 s'))
  })

  it('takes the next start from the queued partite, never the real start of one in milling', async () => {
    const { card } = await renderQueue()
    expect(await screen.findByTestId('queue-next-start')).toHaveTextContent('Prossimo avvio ~10:40')
    // the end of the milling one's prediction, already past the clock of the test
    expect(within(card('C0023')).getByTestId('queue-card-details')).toHaveTextContent('fine a momenti')
  })

  it('keeps "Avvia" disabled at full capacity, with the reason written under it', async () => {
    capacity = 1
    const { card } = await renderQueue()
    expect(within(card('C0022')).getByTestId('queue-action-milling')).toBeDisabled()
    expect(within(card('C0022')).getByTestId('queue-action-reason')).toHaveTextContent('Capienza piena 1/1')
  })

  it('starts the milling through the outbox (key, expected status) and registers the undo after the answer', async () => {
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    expect(statusRequests[0]).toMatchObject({ id: 12, body: { status: 'milling', expect_status: 'queued' } })
    expect(statusRequests[0].key).toMatch(/^[0-9a-f-]{36}$/)
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({
      page: 'queue',
      undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: 501 } },
    }))
    expect(millingStart.beforeStart).toHaveBeenCalledWith(expect.objectContaining({ id: 12, status: 'queued' }))
  })

  it('keeps a started milling in its new lane after the answer, until the queue is read again: never back in the queue for a tap', async () => {
    const { lane, card } = await renderQueue()
    const codes = (name) => within(lane(name)).queryAllByTestId('queue-ticket-card').map((item) => item.textContent.match(/C00\d\d/)[0])
    let release
    queueGate = new Promise((resolve) => { release = resolve })
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    // answered: its undo registered and the operation out of the outbox (no «in attesa» badge),
    // the queue's next read still on its way
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ undo: { body: { event_id: 501 } } }))
    await waitFor(() => expect(within(card('C0022')).queryByTestId('queue-card-pending')).toBeNull())
    expect(codes('queued')).toEqual([])
    expect(codes('milling')).toEqual(expect.arrayContaining(['C0022']))
    // the read comes back with the server's state: the card stays where it is
    tickets = tickets.map((item) => (item.id === 12 ? { ...item, status: 'milling', allowed_transitions: TRANSITIONS.milling } : item))
    release()
    queueGate = null
    await waitFor(() => expect(codes('milling')).toEqual(expect.arrayContaining(['C0022'])))
    expect(codes('queued')).toEqual([])
  })

  it('drops the undo of an earlier action as soon as a new one starts: "Annulla" never undoes the older one', async () => {
    let answer
    const until = new Promise((resolve) => { answer = resolve })
    statusAnswers = [{ status: 200, until, body: { status: 'milling', ticket_id: 12, event_id: 502, already_applied: false } }]
    undoStore.setLastAction({ type: 'enqueue', page: 'queue', description: 'Annulla l\'accodamento', undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: 400 } } })
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    // the start is on its way: the enqueue's undo is gone, and the start's is not there yet
    expect(undoStore.getLastAction()).toBeNull()
    answer()
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ undo: { body: { event_id: 502 } } }))
  })

  it('gives the earlier undo back when the new action registers none (refused, cancelled)', async () => {
    statusAnswers = [{ status: 409, body: { detail: 'Stato cambiato', code: 'stale_status', current_status: 'milling' } }]
    const earlier = { type: 'enqueue', page: 'queue', description: 'Annulla l\'accodamento', undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: 400 } } }
    undoStore.setLastAction(earlier)
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ undo: { body: { event_id: 400 } } }))
  })

  it('shows a refused transition on its card and registers no undo', async () => {
    failStatus = 500
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    await waitFor(() => expect(statusRequests.length).toBeGreaterThan(0))
    // the outbox retries a 5xx by itself: the card says so, with its "waiting" badge
    const error = await screen.findByTestId('queue-card-error')
    expect(error).toHaveTextContent('HTTP 500')
    expect(card('C0022')).toContainElement(error)
    expect(within(card('C0022')).getByTestId('queue-card-pending')).toBeInTheDocument()
    expect(within(card('C0022')).getByTestId('queue-card-discard')).toBeInTheDocument()
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('puts the focus on the title of "Completa" on a touch screen, so no keyboard covers the buttons', async () => {
    window.localStorage.setItem(TOUCH_MODE_STORAGE_KEY, 'on')
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0023')).getByTestId('queue-action-completed'))
    const dialog = await screen.findByTestId('queue-complete-dialog')
    await waitFor(() => expect(within(dialog).getByRole('heading', { name: 'Completa la partita n. 9' })).toHaveFocus())
    expect(within(dialog).getByTestId('queue-batch-liters')).not.toHaveFocus()
  })

  it('completes with the oil in ONE request (litres, then kilos)', async () => {
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0023')).getByTestId('queue-action-completed'))
    const dialog = await screen.findByTestId('queue-complete-dialog')
    const liters = within(dialog).getByTestId('queue-batch-liters')
    expect(liters).toHaveFocus() // the operator opened it to type the oil
    fireEvent.change(liters, { target: { value: '52.4' } })
    fireEvent.click(within(dialog).getByTestId('queue-complete-submit'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    expect(statusRequests[0].body).toMatchObject({ status: 'completed', expect_status: 'milling', oil_liters: '52.4' })
    expect(statusRequests[0].body).not.toHaveProperty('oil_kg')
    await waitFor(() => expect(screen.queryByTestId('queue-complete-dialog')).toBeNull())

    // the answered completion stays on the card until the queue is read again; this server still
    // says milling, so the card is back with its completion once that read is in
    // (the card moves lane, so it is looked up again at every try)
    fireEvent.click(await waitFor(() => within(card('C0023')).getByTestId('queue-action-completed')))
    const again = await screen.findByTestId('queue-complete-dialog')
    fireEvent.click(within(again).getByTestId('oil-unit-kg'))
    fireEvent.change(within(again).getByTestId('queue-batch-kg'), { target: { value: '48' } })
    fireEvent.click(within(again).getByTestId('queue-complete-submit'))
    await waitFor(() => expect(statusRequests).toHaveLength(2))
    expect(statusRequests[1].body).toMatchObject({ status: 'completed', oil_kg: '48' })
    expect(statusRequests[1].body).not.toHaveProperty('oil_liters')
    expect(window.localStorage.getItem('oilmill-oil-unit')).toBe('kg')
  })

  it('asks for the oil before "Completa e salva", and completes without it on request', async () => {
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0023')).getByTestId('queue-action-completed'))
    const dialog = await screen.findByTestId('queue-complete-dialog')
    fireEvent.click(within(dialog).getByTestId('queue-complete-submit'))
    expect(await within(dialog).findByText('Inserisci i litri da salvare.')).toBeInTheDocument()
    expect(statusRequests).toEqual([])
    fireEvent.click(within(dialog).getByTestId('queue-complete-skip'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    expect(statusRequests[0].body).not.toHaveProperty('oil_liters')
  })

  it('says the board did not load instead of showing an empty queue', async () => {
    failQueue = true
    render(<UiProvider env="test"><ConnectivityProvider user={USER}><QueuePage user={USER} /></ConnectivityProvider></UiProvider>)
    expect(await screen.findByTestId('queue-error')).toBeInTheDocument()
    expect(screen.queryByTestId('queue-board')).toBeNull()
    failQueue = false
    fireEvent.click(screen.getByTestId('queue-retry'))
    expect(await screen.findByTestId('queue-board')).toBeInTheDocument()
  })

  it('offers «Riprova» inside the error of a board that did not load, and reads the queue again with it', async () => {
    failQueue = true
    render(<UiProvider env="test"><ConnectivityProvider user={USER}><QueuePage user={USER} /></ConnectivityProvider></UiProvider>)
    const error = await screen.findByTestId('queue-error')
    expect(error).toHaveAttribute('role', 'alert')
    const retry = within(error).getByRole('button', { name: 'Riprova' })
    expect(retry).toHaveAttribute('data-test-subj', 'queue-retry')
    const reads = () => fetch.mock.calls.filter(([url]) => String(url).includes('scope=active')).length
    const before = reads()
    fireEvent.click(retry)
    await waitFor(() => expect(reads()).toBe(before + 1))
    expect(await screen.findByTestId('queue-error')).toBeInTheDocument()
  })

  it('shows the server archive of the collected partite in its own tab and drops the per-device archive', async () => {
    window.localStorage.setItem('oilmill.archivedQueueTickets', '[11]')
    archived = [ticket(20, 5, 'collected', 'C0001', { updated_at: '2026-11-10T10:00:00+01:00', batch: { id: 40, oil_liters: '13.75', oil_kg: '12.60' } })]
    await renderQueue()
    expect(window.localStorage.getItem('oilmill.archivedQueueTickets')).toBeNull()
    fireEvent.click(screen.getByTestId('queue-tab-archive'))
    const row = await screen.findByTestId('queue-archive-row')
    expect(row).toHaveTextContent('#5')
    expect(row).toHaveTextContent('C0001')
    expect(screen.queryByTestId('queue-board')).toBeNull()
    // the archive holds the collected partite only: no "Pronte" or "Ritirate" filter that would always find all or none
    expect(screen.queryByTestId('data-table-chip-completed')).toBeNull()
    expect(screen.queryByTestId('data-table-chip-collected')).toBeNull()
  })
})

describe('QueuePage and the milling lines', () => {
  const TWO_LINES = [
    { id: 1, code: 'L1', name: 'Linea 1', is_active: true },
    { id: 2, code: 'L2', name: 'Linea sinistra', is_active: true },
  ]
  const linesRead = () => waitFor(() => expect(fetch.mock.calls.some(([url]) => String(url).includes('/processing-lines/?active=true'))).toBe(true))

  it('with more than one active line asks the line of a start and sends it with the start', async () => {
    lines = TWO_LINES
    const { card } = await renderQueue()
    await linesRead()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    const dialog = await screen.findByTestId('queue-line-dialog')
    expect(dialog).toHaveTextContent('Su quale linea va la partita n. 8?')
    expect(within(dialog).getByTestId('queue-line-option-2')).toHaveTextContent('L2 · Linea sinistra')
    expect(within(dialog).getByTestId('queue-line-confirm')).toBeDisabled()
    expect(statusRequests).toHaveLength(0)

    fireEvent.click(within(within(dialog).getByTestId('queue-line-option-2')).getByRole('radio'))
    fireEvent.click(within(dialog).getByTestId('queue-line-confirm'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    expect(statusRequests[0].body).toMatchObject({ status: 'milling', expect_status: 'queued', line_id: 2 })
    expect(millingStart.beforeStart).toHaveBeenCalled()
  })

  it('reads the lines again before a start: one switched off since the page loaded is not offered', async () => {
    lines = TWO_LINES
    const { card } = await renderQueue()
    await linesRead()
    lines = [TWO_LINES[0], { id: 3, code: 'L3', name: 'Linea nuova', is_active: true }]
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    const dialog = await screen.findByTestId('queue-line-dialog')
    expect(within(dialog).getByTestId('queue-line-option-3')).toBeInTheDocument()
    expect(within(dialog).queryByTestId('queue-line-option-2')).toBeNull()
  })

  it('starts without a line when the operator leaves it unstated', async () => {
    lines = TWO_LINES
    const { card } = await renderQueue()
    await linesRead()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    const dialog = await screen.findByTestId('queue-line-dialog')
    fireEvent.click(within(within(dialog).getByTestId('queue-line-option-default')).getByRole('radio'))
    fireEvent.click(within(dialog).getByTestId('queue-line-confirm'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    expect(statusRequests[0].body).not.toHaveProperty('line_id')
  })

  it('proposes the line of the booking for a partita that comes from one', async () => {
    lines = TWO_LINES
    tickets = tickets.map((item) => (item.id === 12 ? { ...item, booking: { id: 5, code: 'PR-5', slot_starts_at: '2026-11-13T10:00:00+01:00' } } : item))
    const { card } = await renderQueue()
    await linesRead()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    const dialog = await screen.findByTestId('queue-line-dialog')
    expect(within(within(dialog).getByTestId('queue-line-option-default')).getByRole('radio')).toBeChecked()
    expect(within(dialog).getByTestId('queue-line-option-default')).toHaveTextContent('Quella della prenotazione')
  })

  it('asks the line of a partita booked on a line switched off since, and sends the one chosen', async () => {
    lines = TWO_LINES
    tickets = tickets.map((item) => (item.id === 12 ? { ...item, booking: { id: 5, code: 'PR-5', line_id: 9, slot_starts_at: '2026-11-13T10:00:00+01:00' } } : item))
    const { card } = await renderQueue()
    await linesRead()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    const dialog = await screen.findByTestId('queue-line-dialog')
    expect(within(within(dialog).getByTestId('queue-line-option-default')).getByRole('radio')).not.toBeChecked()
    expect(within(dialog).getByTestId('queue-line-confirm')).toBeDisabled()
    fireEvent.click(within(within(dialog).getByTestId('queue-line-option-1')).getByRole('radio'))
    fireEvent.click(within(dialog).getByTestId('queue-line-confirm'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    expect(statusRequests[0].body).toMatchObject({ status: 'milling', line_id: 1 })
  })

  it('spins the start only while its request runs, not while the line is asked', async () => {
    lines = TWO_LINES
    let answer
    statusAnswers = [{ until: new Promise((resolve) => { answer = resolve }), status: 200,
      body: { status: 'milling', ticket_id: 12, event_id: 501, already_applied: false, warnings: [] } }]
    const { card } = await renderQueue()
    await linesRead()
    const start = within(card('C0022')).getByTestId('queue-action-milling')
    fireEvent.click(start)
    const dialog = await screen.findByTestId('queue-line-dialog')
    expect(start).not.toHaveAttribute('data-loading')
    fireEvent.click(within(within(dialog).getByTestId('queue-line-option-2')).getByRole('radio'))
    fireEvent.click(within(dialog).getByTestId('queue-line-confirm'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    // the request on its way: the card's action spins (the card already shows the partita milling)
    const spinning = () => card('C0022').querySelector('[data-test-subj^="queue-action-"][data-loading]')
    await waitFor(() => expect(spinning()).not.toBeNull())
    answer()
    await waitFor(() => expect(spinning()).toBeNull())
  })

  it('keeps the chosen line when the start goes again after a refusal of the guard', async () => {
    lines = TWO_LINES
    statusAnswers = [{ status: 409, body: { detail: 'Fascicolo richiesto.', code: 'fascicolo_required', overridable: true } }]
    millingStart.onStartRefused.mockResolvedValue({ retry: true, body: { override_reason: 'fascicolo in consegna domani' } })
    const { card } = await renderQueue()
    await linesRead()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    const dialog = await screen.findByTestId('queue-line-dialog')
    fireEvent.click(within(within(dialog).getByTestId('queue-line-option-1')).getByRole('radio'))
    fireEvent.click(within(dialog).getByTestId('queue-line-confirm'))
    await waitFor(() => expect(statusRequests).toHaveLength(2))
    expect(statusRequests[0].body).toMatchObject({ line_id: 1 })
    expect(statusRequests[1].body).toMatchObject({ line_id: 1, override_reason: 'fascicolo in consegna domani' })
  })

  it('keeps the partita queued when the operator closes the question', async () => {
    lines = TWO_LINES
    const { card } = await renderQueue()
    await linesRead()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    fireEvent.click(within(await screen.findByTestId('queue-line-dialog')).getByTestId('queue-line-cancel'))
    await waitFor(() => expect(screen.queryByTestId('queue-line-dialog')).toBeNull())
    expect(statusRequests).toHaveLength(0)
    expect(millingStart.beforeStart).not.toHaveBeenCalled()
    await waitFor(() => expect(within(card('C0022')).getByTestId('queue-action-milling')).toBeEnabled())
  })

  it('asks nothing with a single active line', async () => {
    lines = TWO_LINES.slice(0, 1)
    const { card } = await renderQueue()
    await linesRead()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    expect(statusRequests[0].body).not.toHaveProperty('line_id')
    expect(screen.queryByTestId('queue-line-dialog')).toBeNull()
  })

  it('lets the tablet choose the line too, from the id, code and name it reads', async () => {
    lines = TWO_LINES.map(({ id, code, name }) => ({ id, code, name }))
    const { card } = await renderQueue({ id: 7, role: 'tablet', username: 'e2e.tablet' })
    await linesRead()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    const dialog = await screen.findByTestId('queue-line-dialog')
    expect(within(dialog).getByTestId('queue-line-option-2')).toHaveTextContent('L2 · Linea sinistra')
    fireEvent.click(within(within(dialog).getByTestId('queue-line-option-2')).getByRole('radio'))
    fireEvent.click(within(dialog).getByTestId('queue-line-confirm'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    expect(statusRequests[0].body).toMatchObject({ status: 'milling', line_id: 2 })
  })
})

describe('QueuePage transitions and the Phase 2 guards', () => {
  it('asks the pickup guard first, then collects and gives it the response', async () => {
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0021')).getByTestId('queue-action-collected'))
    await waitFor(() => expect(pickup.afterPickup).toHaveBeenCalledTimes(1))
    expect(pickup.beforePickup).toHaveBeenCalledWith(expect.objectContaining({ id: 11 }))
    expect(statusRequests.map((request) => [request.id, request.body.status])).toEqual([[11, 'collected']])
    expect(pickup.afterPickup).toHaveBeenCalledWith(expect.objectContaining({ id: 11 }), expect.objectContaining({ warnings: [{ code: 'open_balance' }] }))
  })

  it('spins the pickup while its guard reads the balance from the server', async () => {
    pickup.beforePickup.mockReturnValue(new Promise(() => {}))
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0021')).getByTestId('queue-action-collected'))
    await waitFor(() => expect(pickup.beforePickup).toHaveBeenCalledTimes(1))
    expect(within(card('C0021')).getByTestId('queue-action-collected')).toHaveAttribute('data-loading')
  })

  it('keeps the partita when the operator cancels the warning', async () => {
    pickup.beforePickup.mockResolvedValue({ proceed: false })
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0021')).getByTestId('queue-action-collected'))
    await waitFor(() => expect(pickup.beforePickup).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => { setTimeout(resolve, 0) })
    expect(statusRequests).toEqual([])
  })

  it('never lets a failing guard block the pickup', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    pickup.beforePickup.mockRejectedValue(new Error('feature bug'))
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0021')).getByTestId('queue-action-collected'))
    await waitFor(() => expect(statusRequests.map((request) => request.body.status)).toEqual(['collected']))
  })

  it('starts the milling with the fields the guard adds (a confirmed override)', async () => {
    millingStart.beforeStart.mockResolvedValue({ proceed: true, body: { override_reason: 'fascicolo in arrivo' } })
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    expect(statusRequests[0]).toMatchObject({ id: 12, body: { status: 'milling', expect_status: 'queued', override_reason: 'fascicolo in arrivo' } })
    expect(statusRequests[0].key).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('does not start the milling when the operator cancels the confirmation', async () => {
    millingStart.beforeStart.mockResolvedValue({ proceed: false })
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    await waitFor(() => expect(millingStart.beforeStart).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => { setTimeout(resolve, 0) })
    expect(statusRequests).toEqual([])
  })
})

// amministrazione-sian-pacchetti.md §2 E0 and §3.3: the new contract of useMillingStartGuard
describe('QueuePage milling start refused by the server', () => {
  const refusal = { detail: 'Fascicolo richiesto prima della molitura', code: 'fascicolo_required', reason_required: true, overridable: true, total_kg: '390.00', threshold_kg: '350.00', policy: 'confirm' }

  it('asks the guard with the refusal and sends the start again with its body', async () => {
    statusAnswers = [{ status: 409, body: refusal }]
    millingStart.onStartRefused.mockResolvedValue({ retry: true, body: { override_reason: 'fascicolo in consegna domani' } })
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    await waitFor(() => expect(statusRequests).toHaveLength(2))
    expect(millingStart.onStartRefused).toHaveBeenCalledTimes(1)
    expect(millingStart.onStartRefused).toHaveBeenCalledWith(expect.objectContaining({ id: 12 }), expect.objectContaining({ code: 'fascicolo_required', total_kg: '390.00', overridable: true }))
    expect(statusRequests[0].body).not.toHaveProperty('override_reason')
    expect(statusRequests[1]).toMatchObject({ id: 12, body: { status: 'milling', expect_status: 'queued', override_reason: 'fascicolo in consegna domani' } })
    // a new operation: a new key, and the undo of the start that happened
    expect(statusRequests[1].key).not.toBe(statusRequests[0].key)
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ undo: { body: { event_id: 501 } } }))
    expect(screen.queryByTestId('conflict-modal')).toBeNull()
    expect(screen.queryByTestId('queue-card-error')).toBeNull()
  })

  it('keeps the partita in the queue, with no error and no undo, when the operator gives up', async () => {
    statusAnswers = [{ status: 409, body: { ...refusal, overridable: false, reason_required: false, policy: 'block' } }]
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    await waitFor(() => expect(millingStart.onStartRefused).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => { setTimeout(resolve, 0) })
    expect(statusRequests).toHaveLength(1)
    expect(screen.queryByTestId('queue-card-error')).toBeNull()
    expect(undoStore.getLastAction()).toBeNull()
    expect(card('C0022')).toHaveAttribute('data-status', 'queued')
  })

  it('asks again when the server refuses the reason too, a few times at most', async () => {
    statusAnswers = [0, 1, 2, 3, 4].map(() => ({ status: 409, body: refusal }))
    millingStart.onStartRefused.mockImplementation(async () => {
      await new Promise((resolve) => { setTimeout(resolve, 50) }) // the operator types the reason
      return { retry: true, body: { override_reason: 'troppo breve?' } }
    })
    const { card } = await renderQueue()
    // while the page handles the refusals (the guard's modal), the card never shows the outbox's
    // failed operation, not even for a moment: every change of the page is looked at
    const flashes = []
    const observer = new MutationObserver(() => {
      const shown = card('C0022')
      if (!shown) return
      const outboxBox = within(shown).queryByTestId('queue-card-error') && !within(shown).queryByTestId('queue-card-error-dismiss')
      if (outboxBox || within(shown).queryByTestId('queue-card-failed')) flashes.push(shown.textContent)
    })
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    // the fourth refusal ends the start: the page's own card error (dismissable), after the
    // fourth request and the third question to the guard
    await waitFor(() => expect(statusRequests).toHaveLength(4))
    await waitFor(() => expect(millingStart.onStartRefused).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(within(card('C0022')).getByTestId('queue-card-error-dismiss')).toBeInTheDocument())
    expect(within(card('C0022')).getByTestId('queue-card-error')).toHaveTextContent('Fascicolo richiesto prima della molitura')
    observer.disconnect()
    expect(flashes).toEqual([])
    // no fifth request, no fourth question to the guard
    expect(statusRequests).toHaveLength(4)
    expect(millingStart.onStartRefused).toHaveBeenCalledTimes(3)
    expect(statusAnswers).toHaveLength(1)
    expect(screen.queryByTestId('conflict-modal')).toBeNull()
  })

  it('shows the refusal on the card when the guard fails', async () => {
    statusAnswers = [{ status: 409, body: refusal }]
    millingStart.onStartRefused.mockRejectedValue(new Error('feature bug'))
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    // the outbox shows the refusal on the card already while the guard is asked: wait for it
    await waitFor(() => expect(millingStart.onStartRefused).toHaveBeenCalledTimes(1))
    // the guard's failure ends the start: the page's own card error (dismissable), no second request
    await waitFor(() => expect(within(card('C0022')).getByTestId('queue-card-error-dismiss')).toBeInTheDocument())
    expect(within(card('C0022')).getByTestId('queue-card-error')).toHaveTextContent('Fascicolo richiesto prima della molitura')
    expect(statusRequests).toHaveLength(1)
    expect(millingStart.onStartRefused).toHaveBeenCalledTimes(1)
  })

  it('never asks the guard about another 409: a conflict stays a conflict', async () => {
    statusAnswers = [{ status: 409, body: { detail: 'Stato cambiato', code: 'stale_status', current_status: 'milling' } }]
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    // the conflict's modal replaces a loading one with the same subject: wait for its content, never hold the first node
    await screen.findByTestId('conflict-mine')
    expect(screen.getByTestId('conflict-modal')).toHaveTextContent('Lo stato della partita è cambiato nel frattempo.')
    expect(millingStart.onStartRefused).not.toHaveBeenCalled()
  })
})

describe('QueuePage wave E slots on the cards and in "Completa"', () => {
  it('mounts the oil correction and the destination badge on completed and collected cards only', async () => {
    await renderQueue()
    fireEvent.click(screen.getByTestId('queue-lane-toggle-collected'))
    await screen.findByText((_, element) => element?.getAttribute?.('data-test-subj') === 'slot-oil-correction' && element.textContent === '14')
    const ids = (testSubj) => screen.getAllByTestId(testSubj).map((item) => Number(item.textContent)).sort()
    expect(ids('slot-oil-correction')).toEqual([11, 14])
    expect(ids('slot-destination-badge')).toEqual([11, 14])
    for (const props of [...slotProps.correction, ...slotProps.destination]) {
      expect(props.user).toMatchObject({ role: 'office' })
      expect(typeof props.onChanged).toBe('function')
    }
  })

  it('sends the destination the slot chose in the same set-status as the oil', async () => {
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0023')).getByTestId('queue-action-completed'))
    const dialog = await screen.findByTestId('queue-complete-dialog')
    expect(within(dialog).getByTestId('slot-destination-field')).toHaveAttribute('data-value', JSON.stringify({ destination: null, tank_id: null }))
    expect(within(dialog).getByTestId('queue-batch-liters')).toHaveFocus() // the slot never takes the focus
    fireEvent.click(within(dialog).getByTestId('slot-destination-t0b'))
    fireEvent.change(within(dialog).getByTestId('queue-batch-liters'), { target: { value: '41.25' } })
    fireEvent.click(within(dialog).getByTestId('queue-complete-submit'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    expect(statusRequests[0].body).toMatchObject({ status: 'completed', oil_liters: '41.25', destination: 't0b', tank_id: 3 })
  })

  it('leaves the request as before when the slot chose nothing, also without the oil', async () => {
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0023')).getByTestId('queue-action-completed'))
    const dialog = await screen.findByTestId('queue-complete-dialog')
    fireEvent.click(within(dialog).getByTestId('queue-complete-skip'))
    await waitFor(() => expect(statusRequests).toHaveLength(1))
    expect(Object.keys(statusRequests[0].body).sort()).toEqual(['expect_status', 'occurred_at', 'status'])
  })

  it('shows a refusal about the tank on the destination field, not in the dialog callout', async () => {
    statusAnswers = [{ status: 409, body: { detail: 'Capienza della botte superata', code: 'tank_capacity_exceeded', tank_id: 3, free_liters: '20.00' } }]
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0023')).getByTestId('queue-action-completed'))
    const dialog = await screen.findByTestId('queue-complete-dialog')
    fireEvent.click(within(dialog).getByTestId('slot-destination-t0b'))
    fireEvent.change(within(dialog).getByTestId('queue-batch-liters'), { target: { value: '41.25' } })
    fireEvent.click(within(dialog).getByTestId('queue-complete-submit'))
    // the stock's own text of the code, with the free litres of the answer
    expect(await within(dialog).findByTestId('slot-destination-error')).toHaveTextContent('La botte non ha posto: liberi 20,00 L.')
    expect(within(dialog).queryByTestId('queue-dialog-error')).toBeNull()
    expect(screen.queryByTestId('conflict-modal')).toBeNull()
  })

  it('has no destination field in "Modifica litri"', async () => {
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0021')).getByTestId('queue-card-menu'))
    fireEvent.click(await screen.findByTestId('queue-menu-edit-oil'))
    const dialog = await screen.findByTestId('queue-edit-oil-dialog')
    expect(within(dialog).queryByTestId('slot-destination-field')).toBeNull()
  })

  // ADM-2: the completion answers the stock warnings of its load
  it('tells the stock warnings of a completion after it, in a toast', async () => {
    statusAnswers = [{ status: 200, body: { status: 'completed', ticket_id: 13, event_id: 502, already_applied: false,
      warnings: [{ code: 'tank_multiple_owners', severity: 'info', tank_id: 3, count: 2 }, { code: 'NEW_STOCK_RULE', severity: 'info' }] } }]
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0023')).getByTestId('queue-action-completed'))
    const dialog = await screen.findByTestId('queue-complete-dialog')
    fireEvent.change(within(dialog).getByTestId('queue-batch-liters'), { target: { value: '41.25' } })
    fireEvent.click(within(dialog).getByTestId('queue-complete-submit'))
    await waitFor(() => expect(screen.queryByTestId('queue-complete-dialog')).toBeNull())
    const toast = await findToast('Partita n. 9 completata, con avvisi')
    expect(toast).toHaveTextContent('La botte contiene olio di più proprietari. · Avviso (NEW_STOCK_RULE)')
    expect(toast).toHaveAttribute('data-toast-color', 'blue')
  })

  // a refusal of a rule (outbox REFUSAL_CODES), never the ConflictModal of someone else's change
  it.each([
    [{ detail: 'Giacenza insufficiente.', code: 'stock_negative', tank_id: 3, available_kg: '4.20' }, "L'olio della partita è già uscito in parte dalla botte: la correzione la lascerebbe sotto zero (disponibili 4,20 kg)."],
    [{ detail: 'Provenienza mista.', code: 'tank_mixed_origin', tank_id: 3 }, 'La botte della partita contiene ora olio di provenienza diversa'],
  ])('tells the stock refusal %# of a corrected oil on a T0B milling, in the dialog', async (body, text) => {
    batchAnswers = [{ status: 409, body }]
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0021')).getByTestId('queue-card-menu'))
    fireEvent.click(await screen.findByTestId('queue-menu-edit-oil'))
    const dialog = await screen.findByTestId('queue-edit-oil-dialog')
    fireEvent.change(within(dialog).getByTestId('queue-batch-liters'), { target: { value: '30' } })
    fireEvent.click(within(dialog).getByTestId('queue-batch-save'))
    expect(await within(dialog).findByTestId('queue-dialog-error')).toHaveTextContent(text)
    expect(screen.queryByTestId('conflict-modal')).toBeNull()
    expect(undoStore.getLastAction()).toBeNull()
    expect(fetch.mock.calls.filter(([url, options]) => String(url).includes('/milling-batches/31/') && options?.method === 'PATCH')).toHaveLength(1)
  })

  it('tells a yield out of the usual range after a completion, as a warning', async () => {
    statusAnswers = [{ status: 200, body: { status: 'completed', ticket_id: 13, event_id: 502, already_applied: false,
      warnings: [{ code: 'yield_out_of_range', yield_percent: '6.00', min_percent: '8.00', max_percent: '30.00' }] } }]
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0023')).getByTestId('queue-action-completed'))
    const dialog = await screen.findByTestId('queue-complete-dialog')
    fireEvent.change(within(dialog).getByTestId('queue-batch-liters'), { target: { value: '21.8' } })
    fireEvent.click(within(dialog).getByTestId('queue-complete-submit'))
    const toast = await findToast('Partita n. 9 completata, con avvisi')
    expect(toast).toHaveTextContent("Resa 6,00%, sotto la minima prevista (8,00%): controlla l'olio registrato.")
    expect(toast).toHaveAttribute('data-toast-color', 'yellow')
  })

  it('tells a yield out of the usual range after a correction of the oil, and keeps its undo', async () => {
    batchAnswers = [{ status: 200, body: { id: 31, version: 3, oil_liters: '130.00', oil_kg: '119.08', oil_measured_unit: 'l',
      warnings: [{ code: 'yield_out_of_range', yield_percent: '35.71', min_percent: '8.00', max_percent: '30.00' }] } }]
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0021')).getByTestId('queue-card-menu'))
    fireEvent.click(await screen.findByTestId('queue-menu-edit-oil'))
    const dialog = await screen.findByTestId('queue-edit-oil-dialog')
    fireEvent.change(within(dialog).getByTestId('queue-batch-liters'), { target: { value: '130' } })
    fireEvent.click(within(dialog).getByTestId('queue-batch-save'))
    const toast = await findToast('Olio della partita n. 7 salvato, con avvisi')
    expect(toast).toHaveTextContent("Resa 35,71%, sopra la massima prevista (30,00%): controlla l'olio registrato.")
    expect(undoStore.getLastAction()).toMatchObject({ type: 'batch_patch' })
  })

  it('tells the yield warning of "Avanza…" with its partita', async () => {
    advanceAnswers = [{ status: 200, body: { completed_id: 13, completed_queue_number: 9, started_queue_numbers: [8], skipped: [],
      warnings: [{ ticket_id: 13, code: 'yield_out_of_range', yield_percent: '6.00', min_percent: '8.00', max_percent: null }] } }]
    await renderQueue()
    fireEvent.click(screen.getByTestId('queue-advance'))
    const dialog = await screen.findByTestId('queue-advance-dialog')
    fireEvent.click(within(dialog).getByTestId('queue-advance-confirm'))
    expect(await findToast('#9: Resa 6,00%, sotto la minima prevista (8,00%)')).toHaveAttribute('data-toast-color', 'yellow')
  })

  it('tells the warnings of "Avanza…" with the partita they are about', async () => {
    advanceAnswers = [{ status: 200, body: { completed_id: 13, completed_queue_number: 9, started_queue_numbers: [8], skipped: [],
      warnings: [{ ticket_id: 13, code: 'tank_multiple_owners', severity: 'info', tank_id: 3, count: 2 }] } }]
    await renderQueue()
    fireEvent.click(screen.getByTestId('queue-advance'))
    const dialog = await screen.findByTestId('queue-advance-dialog')
    fireEvent.click(within(dialog).getByTestId('queue-advance-confirm'))
    await waitFor(() => expect(screen.queryByTestId('queue-advance-dialog')).toBeNull())
    expect(await findToast('#9: La botte contiene olio di più proprietari.')).toHaveAttribute('data-toast-color', 'blue')
  })
})

describe('QueuePage opened from a staff notification', () => {
  const tree = () => (
    <UiProvider env="test">
      <ConnectivityProvider user={USER}>
        <QueuePage user={USER} />
      </ConnectivityProvider>
    </UiProvider>
  )
  const cardOf = (id) => screen.getAllByTestId('queue-ticket-card').find((item) => item.getAttribute('data-ticket-id') === String(id))
  const highlighted = () => screen.getAllByTestId('queue-ticket-card').filter((item) => item.getAttribute('data-highlighted') === 'true')

  it('shows the partita it points to: filters reset, its lane open, its card highlighted, then released', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const { rerender } = render(tree())
      await screen.findAllByTestId('queue-ticket-card')
      fireEvent.change(screen.getByTestId('queue-search'), { target: { value: 'C0022' } })
      await waitFor(() => expect(screen.getAllByTestId('queue-ticket-card')).toHaveLength(1))
      expect(highlighted()).toEqual([])

      // the collected partita of an oil correction: hidden by the search and in the closed lane
      notification.focusTarget = { type: 'queue', page: 'queue', id: 14 }
      rerender(tree())
      await waitFor(() => expect(cardOf(14)).toHaveAttribute('data-highlighted', 'true'))
      expect(screen.getByTestId('queue-search')).toHaveValue('')
      expect(within(screen.getByTestId('queue-lane-collected')).getByTestId('queue-ticket-card')).toBe(cardOf(14))
      expect(highlighted()).toEqual([cardOf(14)])
      expect(notification.clearFocusTarget).not.toHaveBeenCalled()

      // a few seconds later the highlight goes and the target is released
      act(() => { vi.advanceTimersByTime(6000) })
      await waitFor(() => expect(notification.clearFocusTarget).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(highlighted()).toEqual([]))
    } finally {
      vi.useRealTimers()
    }
  })

  it('only releases a target that is not on the board, and ignores the targets of other pages', async () => {
    notification.focusTarget = { type: 'weighing', page: 'weighings', id: 12 }
    const { rerender } = render(tree())
    await screen.findAllByTestId('queue-ticket-card')
    expect(highlighted()).toEqual([])
    expect(notification.clearFocusTarget).not.toHaveBeenCalled()

    notification.focusTarget = { type: 'queue', page: 'queue', id: 99 }
    rerender(tree())
    await waitFor(() => expect(notification.clearFocusTarget).toHaveBeenCalledTimes(1))
    expect(highlighted()).toEqual([])
  })
})

describe('QueuePage transitions map', () => {
  it('reads the transitions map again after every resync (network or websocket back)', async () => {
    await renderQueue()
    const transitionReads = () => fetch.mock.calls.filter(([url]) => String(url).includes('/queue-tickets/transitions/')).length
    await waitFor(() => expect(transitionReads()).toBe(1))
    window.dispatchEvent(new CustomEvent('oilmill:resync', { detail: { source: 'network' } }))
    await waitFor(() => expect(transitionReads()).toBe(2))
  })
})

describe('QueuePage "Avanza…"', () => {
  const advance = async () => {
    fireEvent.click(screen.getByTestId('queue-advance'))
    return screen.findByTestId('queue-advance-dialog')
  }

  it('always sends expected_completed_id, explicitly null when nothing should complete', async () => {
    tickets = [ticket(12, 8, 'queued', 'C0022')]
    await renderQueue()
    const dialog = await advance()
    expect(within(dialog).getByTestId('queue-advance-preview')).toHaveTextContent('Avvia #8 (C0022).')
    fireEvent.click(within(dialog).getByTestId('queue-advance-confirm'))
    await waitFor(() => expect(advanceRequests).toHaveLength(1))
    expect(advanceRequests[0]).toHaveProperty('expected_completed_id', null)
  })

  it('names the partita the server will complete even while this device has an operation on it', async () => {
    failStatus = 500 // the completion of #9 stays waiting on this device (5xx: retried)
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0023')).getByTestId('queue-action-completed'))
    const complete = await screen.findByTestId('queue-complete-dialog')
    fireEvent.click(within(complete).getByTestId('queue-complete-skip'))
    await waitFor(() => expect(within(card('C0023')).getByTestId('queue-card-pending')).toBeInTheDocument())

    const dialog = await advance()
    // the server still has #9 milling: the preview says so (the old preview left it out and
    // sent no expectation, so the server completed a partita the dialog did not name)
    expect(within(dialog).getByTestId('queue-advance-preview')).toHaveTextContent('Completa #9 (C0023)')
    expect(within(dialog).getByTestId('queue-advance-waiting')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByTestId('queue-advance-confirm'))
    await waitFor(() => expect(advanceRequests).toHaveLength(1))
    expect(advanceRequests[0]).toEqual({ expected_completed_id: 13 })
  })

  it('does not assume a capacity of 1 when the insights are unavailable', async () => {
    failInsights = true
    tickets = [ticket(12, 8, 'queued', 'C0022'), ticket(15, 10, 'queued', 'C0025')]
    await renderQueue()
    const dialog = await advance()
    const preview = within(dialog).getByTestId('queue-advance-preview')
    expect(preview).toHaveTextContent('fino alla capienza')
    expect(preview).not.toHaveTextContent('#8')
    expect(within(dialog).getByTestId('queue-advance-confirm')).toBeEnabled()
  })
})

// The domain review of wave E (docs/specs/amministrazione-revisione-ondata-e.md): the guard's
// refusal without the legal threshold (A6), the warnings of a start (A1), a completion that is
// not undoable and the oil locked after it, corrected through the formal correction (A4).
describe('QueuePage and the domain review of wave E', () => {
  const ADMIN_USER = { id: 5, role: 'admin', username: 'e2e.admin', policy_roles: { oil_correction_roles: 'admins' } }

  it('asks the guard on a 409 threshold_missing too', async () => {
    statusAnswers = [{ status: 409, body: { detail: 'Soglia mancante', code: 'threshold_missing', reason_required: true, overridable: true, threshold: 'FASCICOLO_SELF_USE_MAX' } }]
    millingStart.onStartRefused.mockResolvedValue({ retry: true, body: { override_reason_code: 'other', override_reason: 'Soglia da registrare oggi' } })
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    await waitFor(() => expect(statusRequests).toHaveLength(2))
    expect(millingStart.onStartRefused).toHaveBeenCalledWith(expect.objectContaining({ id: 12 }), expect.objectContaining({ code: 'threshold_missing' }))
    expect(statusRequests[1].body).toMatchObject({ status: 'milling', override_reason_code: 'other', override_reason: 'Soglia da registrare oggi' })
    // the start is over (its undo registered) before the next test
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ undo: { body: { event_id: 501 } } }))
    expect(screen.queryByTestId('queue-card-error')).toBeNull()
  })

  it('tells the warnings of a start in a toast', async () => {
    statusAnswers = [{ status: 200, body: { status: 'milling', ticket_id: 12, event_id: 503, already_applied: false, undoable: true,
      warnings: [{ code: 'MOLENDA_WITHOUT_FASCICOLO', severity: 'warning', ticket_id: 12, policy: 'confirm', molenda_mode: 'percent' }] } }]
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-action-milling'))
    const toast = await findToast('Partita n. 8 avviata con avvisi')
    expect(toast).toHaveTextContent('Molenda senza fascicolo')
    expect(toast).toHaveAttribute('data-toast-color', 'yellow')
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ undo: { body: { event_id: 503 } } }))
  })

  it('registers no undo for a completion the server says is not undoable', async () => {
    statusAnswers = [{ status: 200, body: { status: 'completed', ticket_id: 13, event_id: 504, already_applied: false, undoable: false } }]
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0023')).getByTestId('queue-action-completed'))
    const dialog = await screen.findByTestId('queue-complete-dialog')
    fireEvent.change(within(dialog).getByTestId('queue-batch-liters'), { target: { value: '41.25' } })
    fireEvent.click(within(dialog).getByTestId('queue-complete-submit'))
    await waitFor(() => expect(screen.queryByTestId('queue-complete-dialog')).toBeNull())
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('opens the formal correction with the typed oil when the oil is locked', async () => {
    batchAnswers = [{ status: 409, body: { detail: "L'olio non si modifica più.", code: 'oil_locked', current_status: 'completed', batch_id: 31 } }]
    const { card } = await renderQueue(ADMIN_USER)
    fireEvent.click(within(card('C0021')).getByTestId('queue-card-menu'))
    fireEvent.click(await screen.findByTestId('queue-menu-edit-oil'))
    const dialog = await screen.findByTestId('queue-edit-oil-dialog')
    fireEvent.change(within(dialog).getByTestId('queue-batch-liters'), { target: { value: '40.65' } })
    fireEvent.click(within(dialog).getByTestId('queue-batch-save'))
    const flyout = await screen.findByTestId('oilcorr-flyout')
    expect(screen.queryByTestId('queue-edit-oil-dialog')).toBeNull()
    expect(await within(flyout).findByTestId('oilcorr-value')).toHaveValue('40,65')
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('leaves the refusal in the dialog for who may not correct the oil', async () => {
    batchAnswers = [{ status: 409, body: { detail: "L'olio non si modifica più.", code: 'oil_locked', current_status: 'completed', batch_id: 31 } }]
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0021')).getByTestId('queue-card-menu'))
    fireEvent.click(await screen.findByTestId('queue-menu-edit-oil'))
    const dialog = await screen.findByTestId('queue-edit-oil-dialog')
    fireEvent.change(within(dialog).getByTestId('queue-batch-liters'), { target: { value: '40.65' } })
    fireEvent.click(within(dialog).getByTestId('queue-batch-save'))
    expect(await within(dialog).findByTestId('queue-dialog-error')).toBeInTheDocument()
    expect(screen.queryByTestId('oilcorr-flyout')).toBeNull()
  })
})

describe('QueuePage card menu, filters and the "Aggiungi partita" flyout', () => {
  it('removes a queued partita after a confirmation that starts on "Annulla", then registers its undo', async () => {
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-card-menu'))
    fireEvent.click(await screen.findByTestId('queue-menu-remove'))
    const cancel = await screen.findByTestId('confirmModalCancelButton')
    // the partita by its number and what happens to it, with the label of the menu on the button
    expect(screen.getByRole('heading', { name: 'Togliere la partita n. 8 dalla coda?' })).toBeInTheDocument()
    expect(screen.getByText('La partita non ha pesate: nessuna torna da accodare.')).toBeInTheDocument()
    expect(screen.getByTestId('confirmModalConfirmButton')).toHaveTextContent('Togli dalla coda')
    await waitFor(() => expect(cancel).toHaveFocus())
    fireEvent.click(cancel)
    await waitFor(() => expect(screen.queryByTestId('confirmModalConfirmButton')).toBeNull())
    expect(writes).toEqual([])

    fireEvent.click(within(card('C0022')).getByTestId('queue-card-menu'))
    fireEvent.click(await screen.findByTestId('queue-menu-remove'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(writes).toEqual([{ path: '/queue-tickets/12/remove/', method: 'POST', body: null }]))
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({
      type: 'remove',
      page: 'queue',
      description: 'Rimetti in coda la partita n. 8',
      undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: 601 } },
    }))
  })

  it('names one action "Togli dalla coda" and says the weighings go back to be queued', async () => {
    tickets = [ticket(12, 8, 'queued', 'C0022', { weighings: [101, 102] })]
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-card-menu'))
    const item = await screen.findByTestId('queue-menu-remove')
    expect(item).toHaveTextContent('Togli dalla coda')
    fireEvent.click(item)
    const modal = await screen.findByTestId('confirm-modal')
    expect(within(modal).getByText('Le sue 2 pesate tornano da accodare.')).toBeInTheDocument()
    expect(modal).not.toHaveTextContent(/Rimuovi/)
  })

  it('says nothing of a number of weighings the board does not know (a board read from the cache)', async () => {
    tickets = [ticket(12, 8, 'queued', 'C0022', { weighings: undefined })]
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-card-menu'))
    fireEvent.click(await screen.findByTestId('queue-menu-remove'))
    const modal = await screen.findByTestId('confirm-modal')
    expect(within(modal).getByText('Le eventuali pesate tornano da accodare.')).toBeInTheDocument()
    expect(modal).not.toHaveTextContent('non ha pesate')
  })

  it('lists the weighings of a partita from its menu, and says when they cannot be read', async () => {
    tickets = [ticket(12, 8, 'queued', 'C0022', { weighings: [101, 102] })]
    weighingRows = {
      101: { id: 101, occurred_at: '2026-11-12T08:30:00+01:00', net_kg: '1234.567', is_validated: true },
      102: { id: 102, occurred_at: '2026-11-12T09:15:00+01:00', net_kg: '80.000', is_validated: false },
    }
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0022')).getByTestId('queue-card-menu'))
    const item = await screen.findByTestId('queue-menu-weighings')
    expect(item).toHaveTextContent('Pesate della partita (2)')
    fireEvent.click(item)
    const modal = await screen.findByTestId('queue-weighings-modal')
    expect(modal).toHaveTextContent('Pesate della partita n. 8')
    expect(await within(modal).findByText('1234,567 kg')).toBeInTheDocument()
    expect(within(modal).getByText('80 kg')).toBeInTheDocument()
    expect(within(modal).getByText('Validata')).toBeInTheDocument()
    expect(within(modal).getByText('Da validare')).toBeInTheDocument()
    fireEvent.click(within(modal).getByTestId('queue-weighings-close'))
    await waitFor(() => expect(screen.queryByTestId('queue-weighings-modal')).toBeNull())

    delete weighingRows[102]
    fireEvent.click(within(card('C0022')).getByTestId('queue-card-menu'))
    fireEvent.click(await screen.findByTestId('queue-menu-weighings'))
    expect(await screen.findByTestId('queue-weighings-error')).toHaveTextContent('Non trovato.')
  })

  it('filters the board by the overdue chip and by the search, and resets both', async () => {
    tickets = [...board(), ticket(15, 10, 'queued', 'C0025', { milling_due_date: '2020-01-01T00:00:00+01:00' })]
    await renderQueue()
    const shown = () => screen.getAllByTestId('queue-ticket-card').map((item) => item.textContent.match(/C00\d\d/)[0]).sort()
    expect(shown()).toEqual(['C0021', 'C0022', 'C0023', 'C0025'])
    expect(screen.getByTestId('queue-filter-overdue')).toHaveTextContent('1')
    fireEvent.click(screen.getByTestId('queue-filter-overdue'))
    await waitFor(() => expect(shown()).toEqual(['C0025']))
    expect(screen.getByTestId('queue-card-due')).toHaveAttribute('data-due', 'overdue')
    fireEvent.click(screen.getByTestId('queue-filter-reset'))
    await waitFor(() => expect(shown()).toEqual(['C0021', 'C0022', 'C0023', 'C0025']))
    fireEvent.change(screen.getByTestId('queue-search'), { target: { value: '#9' } })
    await waitFor(() => expect(shown()).toEqual(['C0023']))
    fireEvent.click(screen.getByTestId('queue-filter-reset'))
    await waitFor(() => expect(shown()).toHaveLength(4))
    expect(screen.getByTestId('queue-search')).toHaveValue('')
  })

  it('shows the board without actions to a role that does not manage the queue', async () => {
    await renderQueue({ id: 9, role: 'viewer', username: 'e2e.viewer' })
    expect(screen.queryByTestId('queue-add-open')).toBeNull()
    expect(screen.queryByTestId('queue-advance')).toBeNull()
    expect(screen.queryAllByTestId(/^queue-action-/)).toEqual([])
    expect(screen.queryAllByTestId('queue-card-menu')).toEqual([])
    expect(fetch.mock.calls.some(([url]) => String(url).includes('/suggestions/'))).toBe(false)
  })

  it('enqueues a suggestion with all its weighings and registers its undo', async () => {
    suggestions = [{
      customer_id: 30, customer_number: 'C0030', full_name: 'Cliente C0030', weighing_ids: [201, 202], weighings_count: 2,
      total_kg: '512.300', group: { is_organic: true, certification: '' }, due_date: '2026-11-20T00:00:00+01:00', is_overdue: false,
    }]
    await renderQueue()
    await waitFor(() => expect(screen.getByTestId('queue-add-open')).toHaveTextContent('Aggiungi partita (1)'))
    fireEvent.click(screen.getByTestId('queue-add-open'))
    const flyout = await screen.findByTestId('queue-add-flyout')
    const suggestion = within(flyout).getByTestId('queue-suggestion-card')
    expect(suggestion).toHaveTextContent('C0030')
    expect(suggestion).toHaveTextContent('Cliente C0030')
    expect(suggestion).toHaveTextContent('2 pesate · 512,3 kg')
    expect(within(suggestion).getByTestId('queue-suggestion-due')).toHaveTextContent('Scade il 20/11/26')
    fireEvent.click(within(suggestion).getByTestId('queue-suggestion-enqueue'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ path: '/queue-tickets/enqueue-weighings/', method: 'POST', body: { customer_id: 30, weighing_ids: [201, 202], is_organic: true } })
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({
      type: 'enqueue', description: "Annulla l'inserimento della partita n. 15", undo: { body: { event_id: 701 } },
    }))
  })

  it('says when a suggestion joined a partita already in the queue, and its undo takes the weighings out of it', async () => {
    suggestions = [{
      customer_id: 22, customer_number: 'C0022', full_name: 'Cliente C0022', weighing_ids: [203, 204], weighings_count: 2,
      total_kg: '361.000', group: { is_organic: false, certification: '' }, due_date: null, is_overdue: false,
    }]
    enqueueAnswer = { status: 200, body: {
      id: 12, queue_ticket_id: 12, queue_number: 8, status: 'queued', olives_kg: '694.500', weighing_ids: [202, 203, 204], event_id: 702, attached: true,
    } }
    await renderQueue()
    await waitFor(() => expect(screen.getByTestId('queue-add-open')).toHaveTextContent('Aggiungi partita (1)'))
    fireEvent.click(screen.getByTestId('queue-add-open'))
    fireEvent.click(within(await screen.findByTestId('queue-suggestion-card')).getByTestId('queue-suggestion-enqueue'))
    await findToast('2 pesate aggiunte alla partita n. 8')
    expect(undoStore.getLastAction()).toMatchObject({ type: 'enqueue', description: 'Togli dalla partita n. 8', undo: { body: { event_id: 702 } } })
  })

  describe('a suggestion whose deliveries may join a partita in the queue', () => {
    const JOINABLE = {
      customer_id: 22, customer_number: 'C0022', full_name: 'Cliente C0022', weighing_ids: [203, 204], weighings_count: 2,
      total_kg: '361.000', group: { is_organic: false, certification: '' }, due_date: null, is_overdue: false,
      joinable_partite: [{ id: 12, queue_number: 8, status: 'queued', same_day: true }, { id: 14, queue_number: 10, status: 'queued', same_day: false }],
    }
    const openChoice = async (user) => {
      await renderQueue(user)
      await waitFor(() => expect(screen.getByTestId('queue-add-open')).toHaveTextContent('Aggiungi partita (1)'))
      await waitFor(() => expect(fetch.mock.calls.some(([url]) => String(url).includes('/app-settings/'))).toBe(true))
      fireEvent.click(screen.getByTestId('queue-add-open'))
      fireEvent.click(within(await screen.findByTestId('queue-suggestion-card')).getByTestId('queue-suggestion-enqueue'))
      return screen.findByTestId('queue-suggestion-target-modal')
    }
    const radio = (modal, subject) => within(within(modal).getByTestId(subject)).getByRole('radio')

    it('asks the partita first, the same day\'s chosen by the rule, and sends the one chosen', async () => {
      suggestions = [JOINABLE]
      enqueueAnswer = { status: 200, body: { queue_ticket_id: 14, queue_number: 10, event_id: 703, attached: true } }
      const modal = await openChoice()
      expect(modal).toHaveTextContent('In quale partita vanno le pesate di C0022?')
      expect(writes).toHaveLength(0)
      expect(radio(modal, 'queue-suggestion-target-12')).toBeChecked()
      fireEvent.click(radio(modal, 'queue-suggestion-target-14'))
      fireEvent.click(within(modal).getByTestId('queue-suggestion-target-submit'))
      await waitFor(() => expect(writes).toHaveLength(1))
      expect(writes[0].body).toMatchObject({ customer_id: 22, weighing_ids: [203, 204], target_ticket_id: 14 })
      await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ description: 'Togli dalla partita n. 10', undo: { body: { event_id: 703 } } }))
    })

    it('chooses nothing in advance when the settings say to ask, and makes a new partita when asked', async () => {
      suggestions = [JOINABLE]
      joinMode = 'ask'
      const modal = await openChoice()
      expect(radio(modal, 'queue-suggestion-target-12')).not.toBeChecked()
      expect(within(modal).getByTestId('queue-suggestion-target-submit')).toBeDisabled()
      fireEvent.click(radio(modal, 'queue-suggestion-target-new'))
      fireEvent.click(within(modal).getByTestId('queue-suggestion-target-submit'))
      await waitFor(() => expect(writes).toHaveLength(1))
      expect(writes[0].body).toMatchObject({ customer_id: 22, target: 'new' })
    })

    it('lets the tablet ask too: nothing chosen in advance when the settings say to ask', async () => {
      suggestions = [JOINABLE]
      joinMode = 'ask'
      enqueueAnswer = { status: 200, body: { queue_ticket_id: 12, queue_number: 8, event_id: 704, attached: true } }
      const modal = await openChoice({ id: 7, role: 'tablet', username: 'e2e.tablet' })
      expect(radio(modal, 'queue-suggestion-target-12')).not.toBeChecked()
      expect(radio(modal, 'queue-suggestion-target-new')).not.toBeChecked()
      expect(within(modal).getByTestId('queue-suggestion-target-submit')).toBeDisabled()
      fireEvent.click(radio(modal, 'queue-suggestion-target-12'))
      fireEvent.click(within(modal).getByTestId('queue-suggestion-target-submit'))
      await waitFor(() => expect(writes).toHaveLength(1))
      expect(writes[0].body).toMatchObject({ customer_id: 22, weighing_ids: [203, 204], target_ticket_id: 12 })
    })

    it('sends nothing when the operator closes the choice', async () => {
      suggestions = [JOINABLE]
      const modal = await openChoice()
      fireEvent.click(within(modal).getByTestId('queue-suggestion-target-cancel'))
      await waitFor(() => expect(screen.queryByTestId('queue-suggestion-target-modal')).toBeNull())
      expect(writes).toHaveLength(0)
    })
  })

  it('drops the earlier undo while a suggestion is enqueued, then registers the enqueue', async () => {
    suggestions = [{ customer_id: 30, customer_number: 'C0030', full_name: 'Cliente C0030', weighing_ids: [201], weighings_count: 1,
      total_kg: '100.000', group: { is_organic: false, certification: '' }, due_date: null, is_overdue: false }]
    let answer
    enqueueUntil = new Promise((resolve) => { answer = resolve })
    undoStore.setLastAction({ type: 'status_change', page: 'queue', description: 'Annulla', undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: 400 } } })
    await renderQueue()
    await waitFor(() => expect(screen.getByTestId('queue-add-open')).toHaveTextContent('Aggiungi partita (1)'))
    fireEvent.click(screen.getByTestId('queue-add-open'))
    fireEvent.click(within(await screen.findByTestId('queue-suggestion-card')).getByTestId('queue-suggestion-enqueue'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(undoStore.getLastAction()).toBeNull()
    answer()
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ type: 'enqueue', undo: { body: { event_id: 701 } } }))
  })

  it('enqueues a partita typed by hand with its kilos as a decimal string', async () => {
    await renderQueue()
    fireEvent.click(screen.getByTestId('queue-add-open'))
    const flyout = await screen.findByTestId('queue-add-flyout')
    fireEvent.click(within(flyout).getByTestId('queue-add-tab-manual'))
    fireEvent.click(within(flyout).getByTestId('queue-quick-enqueue-customer'))
    fireEvent.change(within(flyout).getByTestId('queue-quick-enqueue-kg'), { target: { value: '120,5' } })
    fireEvent.click(within(flyout).getByTestId('queue-quick-enqueue-submit'))
    await waitFor(() => expect(writes).toEqual([{ path: '/queue-tickets/enqueue-customer/', method: 'POST', body: { customer_id: 22, olives_kg: '120.5' } }]))
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ type: 'enqueue', undo: { body: { event_id: 701 } } }))
    // the form is ready for the next one
    await waitFor(() => expect(within(flyout).getByTestId('queue-quick-enqueue-kg')).toHaveValue(''))
  })

  it('hides the earlier undo while the oil is on its way, and gives it back when it is refused', async () => {
    let release
    const until = new Promise((resolve) => { release = resolve })
    batchAnswers = [{ status: 400, until, body: { detail: 'Litri non validi.', code: 'invalid' } }]
    undoStore.setLastAction({ type: 'enqueue', page: 'queue', description: 'Annulla l\'accodamento', undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: 400 } } })
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0021')).getByTestId('queue-card-menu'))
    fireEvent.click(await screen.findByTestId('queue-menu-edit-oil'))
    const dialog = await screen.findByTestId('queue-edit-oil-dialog')
    fireEvent.change(within(dialog).getByTestId('queue-batch-liters'), { target: { value: '30' } })
    fireEvent.click(within(dialog).getByTestId('queue-batch-save'))
    await waitFor(() => expect(fetch.mock.calls.some(([url, options]) => String(url).includes('/milling-batches/31/') && options?.method === 'PATCH')).toBe(true))
    expect(undoStore.getLastAction()).toBeNull()
    release()
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ undo: { body: { event_id: 400 } } }))
  })

  it('corrects the oil of a completed partita with If-Match, and its undo restores what was measured', async () => {
    batchAnswers = [{ status: 200, body: { id: 31, version: 3, oil_liters: '30.00', oil_kg: '27.48', oil_measured_unit: 'l' } }]
    const { card } = await renderQueue()
    fireEvent.click(within(card('C0021')).getByTestId('queue-card-menu'))
    fireEvent.click(await screen.findByTestId('queue-menu-edit-oil'))
    const dialog = await screen.findByTestId('queue-edit-oil-dialog')
    expect(dialog).toHaveTextContent('Olio della partita n. 7')
    // a correction starts from the recorded quantity
    expect(within(dialog).getByTestId('queue-batch-liters')).toHaveDisplayValue('41,25')
    fireEvent.change(within(dialog).getByTestId('queue-batch-liters'), { target: { value: '30' } })
    fireEvent.click(within(dialog).getByTestId('queue-batch-save'))
    await waitFor(() => expect(screen.queryByTestId('queue-edit-oil-dialog')).toBeNull())
    const patch = fetch.mock.calls.find(([url, options]) => String(url).includes('/milling-batches/31/') && options?.method === 'PATCH')
    expect(JSON.parse(patch[1].body)).toEqual({ oil_liters: '30' })
    expect(patch[1].headers['If-Match']).toBe('"2"')
    expect(undoStore.getLastAction()).toMatchObject({
      type: 'batch_patch',
      description: "Ripristina l'olio della partita n. 7",
      undo: { endpoint: '/milling-batches/31/', method: 'PATCH', body: { oil_liters: '41.25' }, ifMatch: 3 },
    })
  })
})

