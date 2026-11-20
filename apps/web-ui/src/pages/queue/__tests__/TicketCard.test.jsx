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
