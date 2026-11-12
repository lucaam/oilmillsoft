import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// the whole page renders: slow in jsdom when the suite runs in parallel (this file only)
configure({ asyncUtilTimeout: 10_000 })

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

// The guards the queue asks before "collected" and "milling" (fase-2-pagamenti-e-limiti.md
// §2.8 and R1), replaced here to check what the page does with their answers.
const { pickup, millingStart } = vi.hoisted(() => ({
  pickup: { beforePickup: vi.fn(), afterPickup: vi.fn(), element: null },
  millingStart: { beforeStart: vi.fn(), element: null },
}))
vi.mock('../../features/credits/usePickupGuard', () => ({ default: () => pickup }))
vi.mock('../../features/compliance/useMillingStartGuard', () => ({ default: () => millingStart }))

import QueuePage from '../QueuePage'

const customer = (number) => ({ id: Number(number.slice(1)), customer_number: number, full_name: `Cliente ${number}`, email: '', mobile: '' })
const TICKETS = [
  {
    id: 11, queue_number: 7, position: 1, status: 'completed', olives_kg: '275.00', customer: customer('C0021'),
    allowed_transitions: ['milling', 'collected'],
    batch: { id: 31, oil_liters: '41.25', oil_yield_l_per_kg: '0.150', started_at: '2026-11-12T08:00:00+01:00' },
  },
  { id: 12, queue_number: 8, position: 2, status: 'queued', olives_kg: '120.00', customer: customer('C0022'), allowed_transitions: ['milling'], batch: null },
]

let statusRequests
const consoleError = console.error
beforeEach(() => {
  // Pre-existing markup, kept as it is in WP0 (WP5 rewrites the card): the card's description
  // list sits inside EuiCard's <p>. Every other error still shows.
  vi.spyOn(console, 'error').mockImplementation((message, ...rest) => {
    if (String(message).includes('validateDOMNesting')) return
    consoleError(message, ...rest)
  })
  statusRequests = []
  pickup.beforePickup.mockReset().mockResolvedValue({ proceed: true })
  pickup.afterPickup.mockReset()
  millingStart.beforeStart.mockReset().mockResolvedValue({ proceed: true })
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const reply = (body) => ({ ok: true, status: 200, json: async () => body })
    const transition = /\/queue-tickets\/(\d+)\/set-status\/$/.exec(url)
    if (transition) {
      statusRequests.push({ id: Number(transition[1]), body: JSON.parse(options.body) })
      return reply({ status: JSON.parse(options.body).status, ticket_id: Number(transition[1]), event_id: 501, warnings: [{ code: 'open_balance' }] })
    }
    if (url.includes('scope=active')) return reply(TICKETS)
    if (url.includes('scope=archived') || url.includes('/suggestions/')) return reply([])
    return reply({})
  }))
})

afterEach(() => {
  vi.clearAllMocks()
})

async function renderQueue() {
  render(<EuiProvider colorMode="light"><QueuePage user={{ role: 'office', username: 'e2e.office' }} /></EuiProvider>)
  const cards = await screen.findAllByTestId('queue-ticket-card')
  const card = (number) => cards.find((item) => item.textContent.includes(number))
  return { completed: card('C0021'), queued: card('C0022') }
}

describe('QueuePage transitions and the Phase 2 guards', { timeout: 20_000 }, () => {
  it('asks the pickup guard first, then collects and gives it the response', async () => {
    const { completed } = await renderQueue()
    fireEvent.click(within(completed).getByTestId('queue-action-collected'))

    await waitFor(() => expect(pickup.afterPickup).toHaveBeenCalledTimes(1))
    expect(pickup.beforePickup).toHaveBeenCalledWith(expect.objectContaining({ id: 11 }))
    expect(statusRequests).toEqual([{ id: 11, body: { status: 'collected' } }])
    expect(pickup.afterPickup).toHaveBeenCalledWith(expect.objectContaining({ id: 11 }), expect.objectContaining({ warnings: [{ code: 'open_balance' }] }))
  })

  it('keeps the partita when the operator cancels the warning', async () => {
    pickup.beforePickup.mockResolvedValue({ proceed: false })
    const { completed } = await renderQueue()
    fireEvent.click(within(completed).getByTestId('queue-action-collected'))
    await waitFor(() => expect(pickup.beforePickup).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => { setTimeout(resolve, 0) })
    expect(statusRequests).toEqual([])
  })

  it('never lets a failing guard block the pickup', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    pickup.beforePickup.mockRejectedValue(new Error('feature bug'))
    const { completed } = await renderQueue()
    fireEvent.click(within(completed).getByTestId('queue-action-collected'))
    await waitFor(() => expect(statusRequests).toEqual([{ id: 11, body: { status: 'collected' } }]))
  })

  it('starts the milling with the fields the guard adds (a confirmed override)', async () => {
    millingStart.beforeStart.mockResolvedValue({ proceed: true, body: { override_reason: 'fascicolo in arrivo' } })
    const { queued } = await renderQueue()
    fireEvent.click(within(queued).getByTestId('queue-action-milling'))
    await waitFor(() => expect(statusRequests).toEqual([{ id: 12, body: { status: 'milling', override_reason: 'fascicolo in arrivo' } }]))
    expect(millingStart.beforeStart).toHaveBeenCalledWith(expect.objectContaining({ id: 12, status: 'queued' }))
  })

  it('does not start the milling when the operator cancels the confirmation', async () => {
    millingStart.beforeStart.mockResolvedValue({ proceed: false })
    const { queued } = await renderQueue()
    fireEvent.click(within(queued).getByTestId('queue-action-milling'))
    await waitFor(() => expect(millingStart.beforeStart).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => { setTimeout(resolve, 0) })
    expect(statusRequests).toEqual([])
  })
})
