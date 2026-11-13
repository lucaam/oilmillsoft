import { act, render } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import { RESYNC_EVENT } from '../../lib/api'
import { getNetworkState } from '../../offline/network'
import { NotificationProvider } from '../NotificationProvider'

// A WebSocket the test opens and closes by hand.
class FakeSocket {
  static instances = []

  constructor(url) {
    this.url = url
    this.listeners = {}
    FakeSocket.instances.push(this)
  }

  addEventListener(type, listener) {
    ;(this.listeners[type] ||= []).push(listener)
  }

  emit(type, event = {}) {
    ;(this.listeners[type] || []).forEach((listener) => listener(event))
  }

  close() {
    this.closed = true
  }
}

const answer = (data) => ({ ok: true, status: 200, headers: new Headers(), json: async () => data })

describe('NotificationProvider realtime (fase-2-ux-offline.md §3.2)', () => {
  it('reports live/polling and emits oilmill:resync when the websocket comes back, not at the first open', () => {
    FakeSocket.instances = []
    vi.stubGlobal('WebSocket', FakeSocket)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({})))
    const resync = vi.fn()
    window.addEventListener(RESYNC_EVENT, resync)
    const { unmount } = render(
      <EuiProvider colorMode="light">
        <NotificationProvider user={{ id: 1, username: 'e2e.tablet', role: 'tablet' }} enabled>
          <span />
        </NotificationProvider>
      </EuiProvider>,
    )
    const [first] = FakeSocket.instances
    expect(first.url).toMatch(/^ws:\/\/.+\/ws\/operations\/$/) // absolute: old tablet browsers
    act(() => first.emit('open'))
    expect(getNetworkState().realtime).toBe('live')
    expect(resync).not.toHaveBeenCalled() // the page loads its own data at start

    act(() => first.emit('close', { code: 1006 }))
    expect(getNetworkState().realtime).toBe('polling')
    // the network is back: reconnect now, without waiting for the backoff
    act(() => { window.dispatchEvent(new Event('online')) })
    const second = FakeSocket.instances[1]
    expect(second).toBeDefined()
    act(() => second.emit('open'))
    expect(getNetworkState().realtime).toBe('live')
    expect(resync).toHaveBeenCalledTimes(1)

    unmount()
    expect(second.closed).toBe(true)
    expect(getNetworkState().realtime).toBe('connecting')
    window.removeEventListener(RESYNC_EVENT, resync)
  })

  it('formats the kilos of a weighing event through lib/format (the server sends "412.500")', async () => {
    FakeSocket.instances = []
    vi.stubGlobal('WebSocket', FakeSocket)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({})))
    const { findByText, unmount } = render(
      <EuiProvider colorMode="light">
        <NotificationProvider user={{ id: 1, username: 'e2e.office', role: 'office', notification_preferences: ['weighing.created'] }} enabled>
          <span />
        </NotificationProvider>
      </EuiProvider>,
    )
    const [socket] = FakeSocket.instances
    act(() => socket.emit('open'))
    const payload = { event: 'weighing.created', id: 7, customer_number: '123', net_kg: '412.500', actor_id: 2 }
    act(() => socket.emit('message', { data: JSON.stringify(payload) }))
    expect(await findByText('Nuova pesata per cliente 123: 412,5 kg')).toBeInTheDocument()
    unmount()
  })
})
