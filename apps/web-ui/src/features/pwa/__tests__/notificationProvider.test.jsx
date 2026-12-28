import { act, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NotificationProvider } from '../../../notifications/NotificationProvider'
import { captureLaunchNotification } from '../../../pwa/launch'

// The push side of the NotificationProvider: no double notification, the badge, the resync after
// the login and the clicks on the system notifications.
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

const json = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/tablet'

function Where() {
  const location = useLocation()
  return <span data-test-subj="where" data-navigation={useNavigationType()}>{`${location.pathname}${location.search}`}</span>
}

// navigator.serviceWorker with a registration, a message channel and the Badging API
function device({ subscribed }) {
  const container = new EventTarget()
  const subscription = subscribed ? { endpoint: ENDPOINT, options: { applicationServerKey: null }, toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } }) } : null
  const registration = {
    showNotification: vi.fn(async () => {}),
    pushManager: { getSubscription: vi.fn(async () => subscription) },
  }
  container.ready = Promise.resolve(registration)
  container.getRegistration = vi.fn(async () => registration)
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container })
  navigator.setAppBadge = vi.fn(async () => {})
  navigator.clearAppBadge = vi.fn(async () => {})
  vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'granted' }))
  return { container, registration }
}

function renderProvider(user, { route = '/dashboard', fetchMock = vi.fn(async () => json({ public_key: 'BKey', enabled: false })) } = {}) {
  FakeSocket.instances = []
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.stubGlobal('fetch', fetchMock)
  const view = render(
    <EuiProvider colorMode="light">
      <MemoryRouter initialEntries={[route]}>
        <NotificationProvider user={user} enabled>
          <Routes><Route path="*" element={<Where />} /></Routes>
        </NotificationProvider>
      </MemoryRouter>
    </EuiProvider>,
  )
  const operations = FakeSocket.instances.find((socket) => socket.url.endsWith('/ws/operations/'))
  act(() => operations.emit('open'))
  const send = (payload) => act(() => operations.emit('message', { data: JSON.stringify(payload) }))
  return { ...view, send, fetchMock }
}

const OFFICE = { id: 3, username: 'e2e.office', role: 'office', notification_preferences: ['weighing.created'] }
const WEIGHING = { event: 'weighing.created', id: 7, customer_number: '123', net_kg: '412.500', actor_id: 2 }

afterEach(() => {
  delete navigator.serviceWorker
  delete navigator.setAppBadge
  delete navigator.clearAppBadge
  window.localStorage.clear()
})

describe('NotificationProvider and push', () => {
  it('leaves the system notification to the push when this device is subscribed; the toast stays', async () => {
    const { registration } = device({ subscribed: true })
    const { send } = renderProvider(OFFICE)
    send(WEIGHING)
    expect(await screen.findByText('Nuova pesata per cliente 123: 412,5 kg')).toBeInTheDocument()
    await waitFor(() => expect(registration.pushManager.getSubscription).toHaveBeenCalled())
    await act(() => Promise.resolve())
    expect(registration.showNotification).not.toHaveBeenCalled()
  })

  it('shows the system notification itself on a device without a push subscription', async () => {
    const { registration } = device({ subscribed: false })
    const { send } = renderProvider(OFFICE)
    send(WEIGHING)
    await waitFor(() => expect(registration.showNotification).toHaveBeenCalledTimes(1))
    expect(registration.showNotification.mock.calls[0][0]).toBe('Nuova pesata')
  })

  it('puts the number of unread notifications on the app icon', async () => {
    device({ subscribed: true })
    const { send, rerender } = renderProvider(OFFICE)
    expect(navigator.clearAppBadge).toHaveBeenCalled()
    send(WEIGHING)
    send({ ...WEIGHING, id: 8 })
    await waitFor(() => expect(navigator.setAppBadge).toHaveBeenLastCalledWith(2))
    navigator.clearAppBadge.mockClear()
    rerender(
      <EuiProvider colorMode="light">
        <MemoryRouter><NotificationProvider user={null} enabled={false}><span /></NotificationProvider></MemoryRouter>
      </EuiProvider>,
    )
    expect(navigator.clearAppBadge).toHaveBeenCalled()
  })

  it('presents this device\'s subscription to the server for the user signed in, never for a viewer', async () => {
    device({ subscribed: true })
    const answers = vi.fn(async (url, init = {}) => (init.method === 'POST' ? json({ subscribed: true }) : json({ public_key: 'BKey', enabled: true })))
    renderProvider({ id: 5, username: 'e2e.tablet', role: 'tablet' }, { fetchMock: answers })
    await waitFor(() => expect(answers.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true))
    const post = answers.mock.calls.find(([, init]) => init?.method === 'POST')
    expect(post[0]).toMatch(/\/api\/v1\/notifications\/push\/$/)
    expect(JSON.parse(post[1].body)).toEqual({ subscription: { endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } } })

    const viewerCalls = vi.fn(async () => json({}))
    renderProvider({ id: 6, username: 'e2e.viewer', role: 'viewer' }, { fetchMock: viewerCalls })
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(viewerCalls.mock.calls.filter(([url]) => String(url).includes('/notifications/push/'))).toEqual([])
  })

  it('waits for a verified session before presenting the subscription', async () => {
    device({ subscribed: true })
    const fetchMock = vi.fn(async () => json({ public_key: 'BKey', enabled: true }))
    renderProvider({ ...OFFICE, session_unverified: true }, { fetchMock })
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/notifications/push/'))).toEqual([])
  })

  it('opens the page of a clicked system notification with the router, by role', async () => {
    const { container } = device({ subscribed: true })
    renderProvider({ id: 5, username: 'e2e.forklift', role: 'forklift' })
    act(() => {
      container.dispatchEvent(new MessageEvent('message', { data: { type: 'oilmill:notification-click', event: 'queue.updated', data: { event: 'queue.updated', id: 12 } } }))
    })
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/tablet_customers'))
    expect(screen.getByTestId('where')).toHaveAttribute('data-navigation', 'PUSH')
    act(() => {
      container.dispatchEvent(new MessageEvent('message', { data: { type: 'oilmill:notification-click', event: 'weighing.created', data: { event: 'weighing.created', id: 7, url: 'https://evil.example/' } } }))
    })
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/weighings'))
    act(() => {
      container.dispatchEvent(new MessageEvent('message', { data: { type: 'something-else', event: 'queue.updated', data: {} } }))
    })
    expect(screen.getByTestId('where')).toHaveTextContent('/weighings')
  })

  it('opens the page of the notification that opened this window, replacing the start address', async () => {
    device({ subscribed: true })
    const history = { state: null, replaceState: vi.fn() }
    captureLaunchNotification({ pathname: '/', search: '?notification=credit.overdue&count=3', hash: '' }, history)
    renderProvider(OFFICE, { route: '/' })
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/credits?status=overdue'))
    expect(screen.getByTestId('where')).toHaveAttribute('data-navigation', 'REPLACE')
    expect(history.replaceState).toHaveBeenCalledWith(null, '', '/')
  })
})
