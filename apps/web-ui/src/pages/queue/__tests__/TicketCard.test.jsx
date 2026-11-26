import { render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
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
  <EuiProvider colorMode="light">
    <TicketCard user={office} capacity={{ used: 0, total: 2, full: false }} onAction={vi.fn()} {...props} />
  </EuiProvider>,
)

describe('TicketCard and the refusals of the outbox', () => {
  it('shows a refused operation of the outbox (a start sent later, from the outbox, and refused)', () => {
    renderCard({ ticket: refused('fascicolo_required') })
    expect(screen.getByTestId('queue-card-failed')).toBeInTheDocument()
    expect(screen.getByTestId('queue-card-error')).toHaveTextContent('Fascicolo richiesto prima della molitura')
    expect(screen.getByTestId('queue-card-discard')).toBeInTheDocument()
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
