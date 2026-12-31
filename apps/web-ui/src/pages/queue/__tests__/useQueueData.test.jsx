import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_CHANGED_EVENT, RESYNC_EVENT } from '../../../lib/api'

// this device's operations still waiting, as the outbox lists them
const outbox = vi.hoisted(() => ({ items: [] }))
vi.mock('../../../offline/useOfflineOperation', () => ({
  usePendingOperations: (prefix = '') => outbox.items.filter((item) => String(item.resource).startsWith(prefix)),
}))

import useQueueData, { POLL_MS } from '../useQueueData'

const OFFICE = { id: 4, role: 'office', username: 'e2e.office' }
const VIEWER = { id: 9, role: 'viewer', username: 'e2e.viewer' }
const TICKETS = [{ id: 12, queue_number: 8, position: 8, status: 'queued', olives_kg: '333.50', customer: { id: 22, customer_number: 'C0022', full_name: 'Cliente C0022' }, allowed_transitions: ['milling'], weighings: [] }]

let reads
const reply = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body })
const count = (path) => reads.filter((read) => read === path).length

beforeEach(() => {
  outbox.items = []
  reads = []
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const { pathname, search } = new URL(url, 'http://ui')
    const path = `${pathname.replace(/^\/api\/v1/, '')}${search}`
    reads.push(path)
    if (path === '/queue-tickets/?scope=active&page_size=200') return reply(TICKETS)
    if (path === '/operations/insights/') return reply({ kpis: { avg_milling_minutes: 50 }, queue_snapshot: { milling_capacity: 2 }, predictions: [] })
    if (path === '/queue-tickets/suggestions/') return reply([])
    if (path === '/queue-tickets/transitions/') return reply({ transitions: { queued: ['milling'], milling: ['queued', 'completed'] }, removable: ['queued'] })
    throw new Error(`richiesta non prevista: ${path}`)
  }))
})

afterEach(() => {
  vi.useRealTimers()
})

const QUEUE = '/queue-tickets/?scope=active&page_size=200'
const SUGGESTIONS = '/queue-tickets/suggestions/'
const TRANSITIONS = '/queue-tickets/transitions/'
const changed = (event) => act(() => { window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event } })) })
// longer than the reload's delay (300 ms) after an event
const pause = () => act(() => new Promise((resolve) => { window.setTimeout(resolve, 500) }))

async function mount(user = OFFICE) {
  const view = renderHook(({ current }) => useQueueData({ user: current }), { initialProps: { current: user } })
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  return view
}

describe('useQueueData reads', () => {
  it('reads the queue, its insights, the suggestions and the transitions once at mount', async () => {
    const { result } = await mount()
    expect(result.current.tickets.map((ticket) => ticket.id)).toEqual([12])
    expect(count(QUEUE)).toBe(1)
    expect(count('/operations/insights/')).toBe(1)
    expect(count(SUGGESTIONS)).toBe(1)
    await waitFor(() => expect(count(TRANSITIONS)).toBe(1))
  })

  it('reads the queue again once after a burst of queue and weighing events, never for the events of other areas', async () => {
    await mount()
    changed('queue.ticket_updated')
    changed('weighing.created')
    changed('queue.ticket_updated')
    await waitFor(() => expect(count(QUEUE)).toBe(2))
    await pause()
    expect(count(QUEUE)).toBe(2)

    changed('customer.updated')
    await pause()
    expect(count(QUEUE)).toBe(2)
  })

  it('reads the queue again after a resync (network or websocket back)', async () => {
    await mount()
    act(() => { window.dispatchEvent(new CustomEvent(RESYNC_EVENT, { detail: { source: 'network' } })) })
    await waitFor(() => expect(count(QUEUE)).toBe(2))
  })

  it('polls the queue every 30 s while the page is visible, and not while it is hidden', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await mount()
    expect(count(QUEUE)).toBe(1)
    act(() => { vi.advanceTimersByTime(POLL_MS) })
    await waitFor(() => expect(count(QUEUE)).toBe(2))

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => { vi.advanceTimersByTime(POLL_MS) })
    await pause()
    expect(count(QUEUE)).toBe(2)
    visibility.mockRestore()
  })

  it('stops reading once unmounted', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { unmount } = await mount()
    unmount()
    changed('queue.ticket_updated')
    act(() => { vi.advanceTimersByTime(POLL_MS) })
    await pause()
    expect(count(QUEUE)).toBe(1)
  })

  it('reads with the rights of the user it has now, without reading again when the user changes', async () => {
    const { result, rerender } = await mount(VIEWER)
    expect(count(SUGGESTIONS)).toBe(0)
    expect(count(TRANSITIONS)).toBe(0)

    rerender({ current: OFFICE })
    await waitFor(() => expect(count(TRANSITIONS)).toBe(1))
    expect(count(QUEUE)).toBe(1)

    // an event, and the reload of a page's action: both ask the suggestions as the office may
    changed('queue.ticket_updated')
    await waitFor(() => expect(count(QUEUE)).toBe(2))
    expect(count(SUGGESTIONS)).toBe(1)
    await act(() => result.current.reload())
    expect(count(QUEUE)).toBe(3)
    expect(count(SUGGESTIONS)).toBe(2)
  })

  it('reads the queue again as soon as an operation of this device is answered', async () => {
    outbox.items = [{ id: 'op-1', resource: 'ticket:12', state: 'pending', type: 'queue.set_status', request: { body: { status: 'milling' } } }]
    const { result, rerender } = await mount()
    expect(result.current.tickets[0].status).toBe('milling')
    expect(count(QUEUE)).toBe(1)

    outbox.items = []
    rerender({ current: OFFICE })
    await waitFor(() => expect(count(QUEUE)).toBe(2))
  })
})
