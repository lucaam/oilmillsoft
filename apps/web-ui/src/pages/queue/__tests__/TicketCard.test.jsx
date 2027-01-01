import { fireEvent, render, screen, within } from '@testing-library/react'
import UiProvider from '../../../ui/UiProvider'
import { describe, expect, it, vi } from 'vitest'
import TicketCard from '../TicketCard'

vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

const office = { id: 4, role: 'office', username: 'e2e.office' }
// a queued partita with a set-status of this device the server refused
const refused = (code) => ({
  id: 12,
  queue_number: 8,
  position: 8,
  status: 'queued',
  olives_kg: '333.50',
  customer: { id: 22, customer_number: 'C0022', full_name: 'Cliente C0022' },
  allowed_transitions: ['milling'],
  batch: null,
  weighings: [],
  sync: { state: 'failed', opId: 'op-1', item: { id: 'op-1', type: 'queue.set_status', lastError: { status: 409, code } } },
})
const renderCard = (props) => render(
  <UiProvider env="test">
    <TicketCard user={office} capacity={{ used: 0, total: 2, full: false }} onAction={vi.fn()} {...props} />
  </UiProvider>,
)

describe('TicketCard and the refusals of the outbox', () => {
  it('shows a refused operation of the outbox (a start sent later, from the outbox, and refused)', () => {
    renderCard({ ticket: refused('fascicolo_required') })
    expect(screen.getByTestId('queue-card-failed')).toBeInTheDocument()
    expect(screen.getByTestId('queue-card-error')).toHaveTextContent('Fascicolo richiesto prima della molitura')
    expect(screen.getByTestId('queue-card-discard')).toBeInTheDocument()
  })

  it('names a start refused for its milling line (invalid_processing_line) as the line', () => {
    renderCard({ ticket: { ...refused('invalid_processing_line'), sync: { ...refused().sync, item: { ...refused().sync.item, lastError: { status: 400, code: 'invalid_processing_line' } } } } })
    expect(screen.getByTestId('queue-card-error')).toHaveTextContent("Operazione non applicata: La linea scelta non esiste o non è più attiva: scegline un'altra.")
    // one full stop, not the reason's and the sentence's
    expect(screen.getByTestId('queue-card-error')).not.toHaveTextContent('..')
  })

  it('hides the refusal the page is handling, and only that one', () => {
    const { unmount } = renderCard({ ticket: refused('fascicolo_required'), handledRefusal: 'fascicolo_required' })
    expect(screen.queryByTestId('queue-card-failed')).toBeNull()
    expect(screen.queryByTestId('queue-card-error')).toBeNull()
    unmount()
    renderCard({ ticket: refused('stale_status'), handledRefusal: 'fascicolo_required' })
    expect(screen.getByTestId('queue-card-failed')).toBeInTheDocument()
    expect(screen.getByTestId('queue-card-error')).toBeInTheDocument()
  })

  it("keeps the page's own error on a handled refusal", () => {
    renderCard({ ticket: refused('fascicolo_required'), handledRefusal: 'fascicolo_required', error: { message: 'Fascicolo richiesto prima della molitura.', retry: vi.fn() } })
    expect(screen.getByTestId('queue-card-error')).toHaveTextContent('Fascicolo richiesto prima della molitura.')
    expect(screen.getByTestId('queue-card-error-dismiss')).toBeInTheDocument()
    expect(screen.queryByTestId('queue-card-failed')).toBeNull()
  })
})

// WH-P (H0-1): the mill's own partita, account `own` with no customer, on the board.
describe('TicketCard of an own partita', () => {
  const own = (status, extra = {}) => ({
    id: 40, queue_number: 21, position: 21, status, olives_kg: '2000.00', account: 'own', customer: null, customer_credit: null,
    compliance: [], allowed_transitions: status === 'queued' ? ['milling'] : status === 'completed' ? ['collected', 'milling'] : ['completed'],
    weighings: [101], batch: null, provenance: null, has_charges: false, ...extra,
  })
  const milled = (status) => own(status, {
    batch: { id: 9, started_at: '2026-11-26T08:00:00+01:00', completed_at: '2026-11-26T09:00:00+01:00', oil_kg: '300.00', oil_liters: '327.51',
      oil_measured_unit: 'kg', sian_mode: 'own', storage_tank: { id: 5, code: 'P1', sian_code: '' }, version: 2 },
  })

  it.each(['queued', 'milling', 'completed', 'collected'])('shows "Conto proprio" and never crashes without a customer (%s)', (status) => {
    renderCard({ ticket: status === 'queued' || status === 'milling' ? own(status) : milled(status), compact: status === 'collected' })
    expect(screen.getByTestId('queue-card-own')).toHaveTextContent('Conto proprio')
    expect(screen.getByTestId('queue-ticket-card')).not.toHaveTextContent('—')
  })

  it("offers none of the customer's actions on an own partita, and shows its tank of the mill", () => {
    renderCard({ ticket: milled('completed') })
    for (const subject of ['charges-open', 'delivery-open', 'queue-notify-email', 'queue-notify-sms', 'stock-destination-badge']) {
      expect(screen.queryByTestId(subject), subject).toBeNull()
    }
    expect(screen.getByTestId('queue-card-own-tank')).toHaveTextContent('Botte P1')
    // the queue's own move stays
    expect(screen.getByTestId('queue-action-collected')).toBeInTheDocument()
  })

  it("keeps the customer's actions on a third-party partita", () => {
    renderCard({ ticket: { ...milled('completed'), account: 'third_party', customer: { id: 3, customer_number: 'C0003', full_name: 'Cliente C0003' } } })
    expect(screen.queryByTestId('queue-card-own')).toBeNull()
    expect(screen.getByTestId('queue-ticket-card')).toHaveTextContent('C0003')
    expect(screen.getByTestId('charges-open')).toBeInTheDocument()
    expect(screen.getByTestId('delivery-open')).toBeInTheDocument()
  })
})

describe('TicketCard of a partita on the board', () => {
  const base = (status, extra = {}) => ({
    id: 12, queue_number: 8, position: 8, status, olives_kg: '333.50', customer: { id: 22, customer_number: 'C0022', full_name: 'Cliente C0022' },
    allowed_transitions: status === 'queued' ? ['milling'] : ['queued', 'completed'], batch: null, weighings: [], ...extra,
  })
  const NOW = new Date('2026-11-13T09:30:00+01:00')

  it('shows how long a milling has run and when the server expects it to end', () => {
    // the end of the server's prediction (never before now), not the start plus the average
    const prediction = { ticket_id: 12, status: 'milling', estimated_start_at: '2026-11-13T09:00:00+01:00', estimated_end_at: '2026-11-13T10:05:00+01:00' }
    renderCard({ ticket: base('milling', { batch: { id: 33, started_at: '2026-11-13T09:00:00+01:00' } }), prediction, avgMillingMinutes: '50.00', now: NOW })
    expect(screen.getByTestId('queue-card-details')).toHaveTextContent('333,5 kg · da 30 min · fine stimata 10:05')
    expect(screen.getByTestId('queue-action-completed')).toHaveTextContent('Completa…')
  })

  it('says a milling longer than the estimate ends at any moment, never at a time already past', () => {
    const prediction = { ticket_id: 12, status: 'milling', estimated_start_at: '2026-11-13T08:00:00+01:00', estimated_end_at: '2026-11-13T09:29:00+01:00' }
    renderCard({ ticket: base('milling', { batch: { id: 33, started_at: '2026-11-13T08:00:00+01:00' } }), prediction, avgMillingMinutes: '50.00', now: NOW })
    expect(screen.getByTestId('queue-card-details')).toHaveTextContent('333,5 kg · da 90 min · fine a momenti')
    expect(screen.getByTestId('queue-card-details')).not.toHaveTextContent('09:29')
  })

  it('shows no estimate of the queue on a start still waiting on this device', () => {
    // the start sent offline: the card is in milling, the server still has it queued
    const prediction = { ticket_id: 12, status: 'queued', estimated_start_at: '2026-11-13T09:40:00+01:00', estimated_end_at: '2026-11-13T10:30:00+01:00' }
    const sync = { state: 'pending', opId: 'op-2', item: { id: 'op-2', type: 'queue.set_status', state: 'pending' } }
    renderCard({ ticket: base('milling', { sync }), prediction, avgMillingMinutes: '50.00', now: NOW })
    expect(screen.getByTestId('queue-card-pending')).toBeInTheDocument()
    expect(screen.getByTestId('queue-card-details')).toHaveTextContent('333,5 kg')
    expect(screen.getByTestId('queue-card-details')).not.toHaveTextContent(/fine|10:30|09:40/)
  })

  it('shows no start estimate on a partita put back in the queue from this device', () => {
    const prediction = { ticket_id: 12, status: 'milling', estimated_start_at: '2026-11-13T09:00:00+01:00', estimated_end_at: '2026-11-13T09:50:00+01:00' }
    const sync = { state: 'pending', opId: 'op-3', item: { id: 'op-3', type: 'queue.set_status', state: 'pending' } }
    renderCard({ ticket: base('queued', { sync }), prediction, now: NOW })
    expect(screen.getByTestId('queue-card-details')).not.toHaveTextContent('avvio stimato')
  })

  it('shows the start the server expects for a queued partita', () => {
    const prediction = { ticket_id: 12, status: 'queued', estimated_start_at: '2026-11-13T09:40:00+01:00', estimated_end_at: '2026-11-13T10:30:00+01:00' }
    renderCard({ ticket: base('queued'), prediction, now: NOW })
    expect(screen.getByTestId('queue-card-details')).toHaveTextContent('333,5 kg · avvio stimato 09:40')
  })

  // the theme gives the variable 3:1 on the track and on the cards in both schemes (theme.test.js)
  it('fills the progress of a milling with the secondary progress colour of the scheme', () => {
    renderCard({ ticket: base('milling', { batch: { id: 33, started_at: '2026-11-13T09:00:00+01:00' } }), avgMillingMinutes: '50.00', now: NOW })
    const progress = screen.getByRole('progressbar', { name: 'Avanzamento della molitura' })
    expect(progress).toHaveAttribute('aria-valuenow', '60')
    expect(progress.style.getPropertyValue('--progress-section-color')).toBe('var(--app-progress-secondary)')
  })

  it('names the line that mills the partita, when the batch has one', () => {
    renderCard({ ticket: base('milling', { batch: { id: 33, started_at: '2026-11-13T09:00:00+01:00', line: { id: 2, code: 'L2', name: 'Linea 2' } } }), avgMillingMinutes: '50.00', now: NOW })
    expect(screen.getByTestId('queue-card-details')).toHaveTextContent('333,5 kg · linea L2 · da 30 min')
  })

  it('asks to resolve a conflict instead of moving the partita', () => {
    const onAction = vi.fn()
    const ticket = base('queued', { sync: { state: 'conflict', opId: 'op-2', item: { id: 'op-2', type: 'queue.set_status' } } })
    renderCard({ ticket, onAction })
    expect(screen.getByTestId('queue-card-conflict')).toHaveTextContent('Da risolvere')
    expect(screen.queryByTestId('queue-action-milling')).toBeNull()
    fireEvent.click(screen.getByTestId('queue-card-resolve'))
    expect(onAction).toHaveBeenCalledWith('resolve', ticket, undefined)
  })

  it('offers a retry now and a discard while the server answers with an error', () => {
    const onAction = vi.fn()
    const ticket = base('queued', { sync: { state: 'pending', opId: 'op-3', item: { id: 'op-3', lastError: { status: 503 } } } })
    renderCard({ ticket, onAction })
    expect(screen.getByTestId('queue-card-pending')).toHaveTextContent('In attesa di invio')
    expect(screen.getByTestId('queue-card-error')).toHaveTextContent('HTTP 503')
    fireEvent.click(screen.getByTestId('queue-card-retry'))
    fireEvent.click(screen.getByTestId('queue-card-discard'))
    expect(onAction.mock.calls.map(([kind]) => kind)).toEqual(['retry-op', 'discard-op'])
  })

  it("keeps its own error with a retry and a close, and the move's busy state", () => {
    const retry = vi.fn()
    const onDismissError = vi.fn()
    const ticket = base('queued')
    renderCard({ ticket, busy: true, error: { message: 'Cambio di stato non riuscito.', retry }, onDismissError })
    expect(screen.getByTestId('queue-action-milling')).toBeDisabled()
    const error = screen.getByTestId('queue-card-error')
    expect(error).toHaveTextContent('Cambio di stato non riuscito.')
    fireEvent.click(within(error).getByTestId('queue-card-retry'))
    fireEvent.click(within(error).getByTestId('queue-card-error-dismiss'))
    expect(retry).toHaveBeenCalledTimes(1)
    expect(onDismissError).toHaveBeenCalledWith(ticket)
  })

  it('names the actions inside the error of a card: «Riprova» and «Chiudi» for its own, «Riprova ora» and «Scarta» for the outbox', () => {
    const retry = vi.fn()
    const { unmount } = renderCard({ ticket: base('queued'), error: { message: 'Cambio di stato non riuscito.', retry } })
    const own = screen.getByTestId('queue-card-error')
    expect(within(own).getByRole('button', { name: 'Riprova' })).toHaveAttribute('data-test-subj', 'queue-card-retry')
    expect(within(own).getByRole('button', { name: 'Chiudi' })).toHaveAttribute('data-test-subj', 'queue-card-error-dismiss')
    expect(within(own).getAllByRole('button').map((button) => button.getAttribute('data-test-subj')).sort()).toEqual(['queue-card-error-dismiss', 'queue-card-retry'])
    fireEvent.click(within(own).getByRole('button', { name: 'Riprova' }))
    expect(retry).toHaveBeenCalledTimes(1)
    unmount()

    renderCard({ ticket: base('queued', { sync: { state: 'pending', opId: 'op-3', item: { id: 'op-3', lastError: { status: 503 } } } }) })
    const outboxError = screen.getByTestId('queue-card-error')
    expect(within(outboxError).getByRole('button', { name: 'Riprova ora' })).toHaveAttribute('data-test-subj', 'queue-card-retry')
    expect(within(outboxError).getAllByRole('button').map((button) => button.getAttribute('data-test-subj')).sort()).toEqual(['queue-card-discard', 'queue-card-retry'])
  })

  it('shows the oil still waiting to be sent from this device', () => {
    renderCard({ ticket: base('milling', { batch: { id: 33, started_at: '2026-11-13T09:00:00+01:00' }, pendingOil: { unit: 'l', value: '41.25' } }), now: NOW })
    expect(screen.getByTestId('queue-card-pending-oil')).toHaveTextContent('41,25 L')
  })

  it('names the partita a number still to come on a provisional card, with no action', () => {
    renderCard({ ticket: { ...base('queued'), id: 'op:9', provisional: true, queue_number: null, allowed_transitions: [], sync: { state: 'pending', opId: 'op-9', item: { id: 'op-9' } } } })
    expect(screen.getByTestId('queue-ticket-card')).toHaveTextContent('#—')
    expect(screen.getByTestId('queue-ticket-card')).toHaveTextContent('Numero assegnato alla sincronizzazione')
    expect(screen.getByTestId('queue-ticket-card')).not.toHaveAttribute('data-ticket-id')
    expect(screen.queryAllByTestId(/^queue-action-/)).toEqual([])
    expect(screen.queryByTestId('queue-card-menu')).toBeNull()
  })

  it('shows the regulatory warnings that matter as badges, the informative ones as one icon', () => {
    const compliance = [
      { code: 'FASCICOLO_REQUIRED', severity: 'danger', total_kg: '400.00', threshold_kg: '350.00' },
      { code: 'COMPLIANCE_PROFILE_MISSING', severity: 'info' },
    ]
    renderCard({ ticket: base('queued', { compliance }) })
    expect(screen.getByTestId('compliance-badge-FASCICOLO_REQUIRED')).toBeInTheDocument()
    expect(screen.queryByTestId('compliance-badge-COMPLIANCE_PROFILE_MISSING')).toBeNull()
    expect(screen.getByTestId('queue-card-compliance-info')).toHaveAttribute('aria-label', 'Profilo da completare')
  })

  it('keeps the reason of a start blocked by the capacity as the description of its button', () => {
    renderCard({ ticket: base('queued'), capacity: { used: 1, total: 1, full: true } })
    const button = screen.getByTestId('queue-action-milling')
    expect(button).toBeDisabled()
    const reason = screen.getByTestId('queue-action-reason')
    expect(reason).toHaveTextContent('Capienza piena 1/1')
    expect(button).toHaveAttribute('aria-describedby', reason.id)
  })
})

