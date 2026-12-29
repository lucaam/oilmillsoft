import { fireEvent, render, screen, within } from '@testing-library/react'
import UiProvider from '../../../ui/UiProvider'
import { afterEach, describe, expect, it, vi } from 'vitest'
import QueueBoard from '../QueueBoard'
import { groupByLane } from '../queueModel'

vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

const office = { id: 4, role: 'office', username: 'e2e.office' }
const ticket = (id, number, status, code) => ({
  id, queue_number: number, position: number, status, olives_kg: '200.00', customer: { id, customer_number: code, full_name: `Cliente ${code}` },
  allowed_transitions: [], batch: status === 'milling' ? { id: 90 + id, started_at: '2026-11-13T09:00:00+01:00' } : null, weighings: [],
})
const LANES = groupByLane([ticket(1, 1, 'queued', 'C0001'), ticket(2, 2, 'queued', 'C0002'), ticket(3, 3, 'milling', 'C0003'), ticket(4, 4, 'collected', 'C0004')])
const initialWidth = window.innerWidth
const setWidth = (width) => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })

function renderBoard(props = {}) {
  return render(
    <UiProvider env="test">
      <QueueBoard lanes={LANES} capacity={{ used: 1, total: 2, full: false }} cardProps={() => ({ user: office, onAction: vi.fn() })} {...props} />
    </UiProvider>,
  )
}
const codes = () => screen.getAllByTestId('queue-ticket-card').map((card) => card.textContent.match(/C000\d/)[0])

afterEach(() => setWidth(initialWidth))

describe('QueueBoard', () => {
  it('shows the four lanes side by side, the collected one closed until opened', () => {
    setWidth(1280)
    renderBoard()
    expect(screen.getByTestId('queue-board')).toHaveAttribute('data-layout', 'columns')
    expect(within(screen.getByTestId('queue-lane-queued')).getAllByTestId('queue-ticket-card')).toHaveLength(2)
    expect(screen.getByTestId('queue-lane-capacity')).toHaveTextContent('1/2')
    expect(screen.getByTestId('queue-lane-count-collected')).toHaveTextContent('1')
    expect(within(screen.getByTestId('queue-lane-completed')).getByTestId('queue-lane-empty')).toHaveTextContent('Nessuna partita')
    const toggle = screen.getByTestId('queue-lane-toggle-collected')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(within(screen.getByTestId('queue-lane-collected')).queryByTestId('queue-ticket-card')).toBeNull()
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(within(screen.getByTestId('queue-lane-collected')).getByTestId('queue-ticket-card')).toHaveTextContent('C0004')
  })

  it('shows one lane at a time below 992 px, as tabs with their counts', () => {
    setWidth(800)
    renderBoard()
    expect(screen.getByTestId('queue-board')).toHaveAttribute('data-layout', 'tabs')
    expect(screen.getByTestId('queue-lane-count-queued')).toHaveTextContent('2')
    expect(screen.getByTestId('queue-lane-count-milling')).toHaveTextContent('1/2')
    expect(screen.getByTestId('queue-lane-count-completed')).toHaveTextContent('0')
    expect(codes()).toEqual(['C0001', 'C0002'])
    fireEvent.click(screen.getByTestId('queue-lane-tab-milling'))
    expect(codes()).toEqual(['C0003'])
    fireEvent.click(screen.getByTestId('queue-lane-tab-collected'))
    expect(codes()).toEqual(['C0004'])
  })

  it('opens the lane of the partita a notification points to', () => {
    setWidth(800)
    const { rerender } = renderBoard()
    rerender(
      <UiProvider env="test">
        <QueueBoard lanes={LANES} capacity={{ used: 1, total: 2, full: false }} cardProps={() => ({ user: office, onAction: vi.fn() })} focusId={4} />
      </UiProvider>,
    )
    expect(codes()).toEqual(['C0004'])
  })

  it('says once, on the queue, that the milling is full', () => {
    setWidth(1280)
    renderBoard({ capacity: { used: 2, total: 2, full: true } })
    const notice = screen.getByTestId('queue-lane-capacity-full')
    expect(notice).toHaveTextContent('Capienza piena 2/2')
    expect(notice).toHaveTextContent('Le partite in coda possono partire quando finisce una molitura.')
    expect(notice).not.toHaveTextContent(/linea/)
    expect(within(screen.getByTestId('queue-lane-queued')).getByTestId('queue-lane-capacity-full')).toBe(notice)
  })
})

