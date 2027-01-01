import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import UiProvider from '../../../ui/UiProvider'
import { notifications as toasts } from '@mantine/notifications'
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NotificationProvider, useNotificationContext } from '../../../notifications/NotificationProvider'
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
  const { openPanel, focusTarget } = useNotificationContext()
  return (
    <>
      <span data-test-subj="where" data-navigation={useNavigationType()} data-focus={focusTarget ? `${focusTarget.page}:${focusTarget.id}` : ''}>{`${location.pathname}${location.search}`}</span>
      <button type="button" data-test-subj="open-panel" onClick={openPanel}>panel</button>
    </>
  )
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
    <UiProvider env="test">
      <MemoryRouter initialEntries={[route]}>
        <NotificationProvider user={user} enabled>
          <Routes><Route path="*" element={<Where />} /></Routes>
        </NotificationProvider>
      </MemoryRouter>
    </UiProvider>,
  )
  const operations = FakeSocket.instances.find((socket) => socket.url.endsWith('/ws/operations/'))
  act(() => operations.emit('open'))
  const send = (payload) => act(() => operations.emit('message', { data: JSON.stringify(payload) }))
  const sendStaff = (payload) => {
    const staff = FakeSocket.instances.find((socket) => socket.url.endsWith('/ws/staff/'))
    act(() => staff.emit('message', { data: JSON.stringify(payload) }))
  }
  return { ...view, send, sendStaff, fetchMock }
}

// GET /notifications/push/ with `config`; the resync's POST is accepted
const pushServer = (config) => vi.fn(async (_url, init = {}) => (init.method === 'POST' ? json({ subscribed: true }) : json(config)))
// the session has read the push configuration (one GET, at the login)
async function configLoaded(fetchMock) {
  await waitFor(() => expect(fetchMock.mock.calls.some(([url, init]) => /\/notifications\/push\/$/.test(url) && (init?.method ?? 'GET') === 'GET')).toBe(true))
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
}
const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

const OFFICE = { id: 3, username: 'e2e.office', role: 'office', notification_preferences: ['weighing.created'] }
const WEIGHING = { event: 'weighing.created', id: 7, customer_number: '123', net_kg: '412.500', actor_id: 2 }

afterEach(() => {
  // the toasts outlive the provider: the next test's would wait in Mantine's queue (limit 4)
  act(() => toasts.clean())
  delete navigator.serviceWorker
  delete navigator.setAppBadge
  delete navigator.clearAppBadge
  window.localStorage.clear()
})

describe('NotificationProvider and push', () => {
  it('leaves the system notification to the push for an event the server pushes here; the toast stays', async () => {
    const { registration } = device({ subscribed: true })
    const fetchMock = pushServer({ public_key: 'BKey', enabled: true, push_events: ['weighing.created', 'queue.updated'] })
    const { send } = renderProvider(OFFICE, { fetchMock })
    await configLoaded(fetchMock)
    send(WEIGHING)
    expect(await screen.findByText('Nuova pesata per il cliente 123: 412,5 kg')).toBeInTheDocument()
    await waitFor(() => expect(registration.pushManager.getSubscription).toHaveBeenCalled())
    await settled()
    expect(registration.showNotification).not.toHaveBeenCalled()
    // read once for the session, never per event
    send({ ...WEIGHING, id: 8 })
    await settled()
    expect(fetchMock.mock.calls.filter(([, init]) => (init?.method ?? 'GET') === 'GET')).toHaveLength(1)
  })

  describe('an office event on a subscribed device', () => {
    const CORRECTION = { event: 'oil_correction.requested', id: 5, batch_id: 31, ticket_id: 11 }
    const office = { ...OFFICE, notification_preferences: ['oil_correction.requested'] }
    const systemNotifications = async (config) => {
      const { registration } = device({ subscribed: true })
      const fetchMock = pushServer(config)
      const { sendStaff } = renderProvider(office, { fetchMock })
      await configLoaded(fetchMock)
      sendStaff(CORRECTION)
      expect(await screen.findByText('Correzione olio da confermare')).toBeInTheDocument()
      await waitFor(() => expect(registration.pushManager.getSubscription).toHaveBeenCalled())
      await settled()
      return registration.showNotification.mock.calls.map(([title]) => title)
    }

    it('shows its system notification while the server does not push it (office pushes off)', async () => {
      expect(await systemNotifications({ public_key: 'BKey', enabled: true, push_events: ['weighing.created'] })).toEqual(['Correzione olio da confermare'])
    })

    it('leaves it to the push once the server pushes it', async () => {
      expect(await systemNotifications({ public_key: 'BKey', enabled: true, push_events: ['weighing.created', 'oil_correction.requested'] })).toEqual([])
    })

    it('shows it with push off on the server, the old subscription still in the browser', async () => {
      expect(await systemNotifications({ public_key: '', enabled: false, push_events: [] })).toEqual(['Correzione olio da confermare'])
    })

    it('shows it when the server does not say which events it pushes', async () => {
      expect(await systemNotifications({ public_key: 'BKey', enabled: true })).toEqual(['Correzione olio da confermare'])
    })
  })

  it('reads the push configuration again when the page comes back: push switched off by the administrator', async () => {
    const { registration } = device({ subscribed: true })
    let config = { public_key: 'BKey', enabled: true, push_events: ['weighing.created'] }
    const fetchMock = vi.fn(async (_url, init = {}) => (init.method === 'POST' ? json({ subscribed: true }) : json(config)))
    const { send } = renderProvider(OFFICE, { fetchMock })
    await configLoaded(fetchMock)
    send(WEIGHING)
    await waitFor(() => expect(registration.pushManager.getSubscription).toHaveBeenCalled())
    await settled()
    expect(registration.showNotification).not.toHaveBeenCalled() // the push brings it

    config = { public_key: '', enabled: false, push_events: [] }
    const reads = () => fetchMock.mock.calls.filter(([, init]) => (init?.method ?? 'GET') === 'GET').length
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(reads()).toBe(2))
    await settled()
    send({ ...WEIGHING, id: 8 })
    await waitFor(() => expect(registration.showNotification).toHaveBeenCalledTimes(1)) // no push any more: the page shows it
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
      <UiProvider env="test">
        <MemoryRouter><NotificationProvider user={null} enabled={false}><span /></NotificationProvider></MemoryRouter>
      </UiProvider>,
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

  // the toasts of the operations socket follow the same map as the pushes
  it.each([
    ['tablet', '/tablet_customers', ''],
    ['office', '/weighings', 'weighings:7'],
  ])('the toast of a new weighing opens the page the %s may open', async (role, path, focus) => {
    device({ subscribed: true })
    const { send } = renderProvider({ id: 5, username: `e2e.${role}`, role, notification_preferences: ['weighing.created'] })
    send(WEIGHING)
    fireEvent.click(await screen.findByText('Nuova pesata per il cliente 123: 412,5 kg'))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(path))
    // the weighings page highlights the record; the tablet view has nothing to highlight
    expect(screen.getByTestId('where')).toHaveAttribute('data-focus', focus)
  })

  it('the toast of a viewer opens nothing: no page, no panel', async () => {
    device({ subscribed: true })
    const { send } = renderProvider({ id: 6, username: 'e2e.viewer', role: 'viewer', notification_preferences: ['weighing.created'] })
    send(WEIGHING)
    fireEvent.click(await screen.findByText('Nuova pesata per il cliente 123: 412,5 kg'))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.getByTestId('where')).toHaveTextContent('/dashboard')
    expect(screen.getByTestId('where')).toHaveAttribute('data-focus', '')
    expect(screen.queryByTestId('notifications-mark-all')).not.toBeInTheDocument()
  })

  it('a queue entry of the notification centre opens the page the forklift may open', async () => {
    device({ subscribed: true })
    const { send } = renderProvider({ id: 7, username: 'e2e.forklift', role: 'forklift', notification_preferences: ['queue.updated'] })
    send({ event: 'queue.updated', id: 12, queue_number: 4, status: 'completed', actor_id: 2 })
    fireEvent.click(screen.getByTestId('open-panel'))
    fireEvent.click(await screen.findByTestId('notification-item'))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/tablet_customers'))
  })

  it('keeps a click that reaches the login page, and opens it after the login', async () => {
    const { container } = device({ subscribed: true })
    FakeSocket.instances = []
    vi.stubGlobal('WebSocket', FakeSocket)
    vi.stubGlobal('fetch', vi.fn(async () => json({ public_key: '', enabled: false })))
    // as main.jsx: the provider is there before the login, disabled
    const app = (user) => (
      <UiProvider env="test">
        <MemoryRouter initialEntries={['/dashboard']}>
          <NotificationProvider user={user} enabled={Boolean(user)}>
            <Routes><Route path="*" element={<Where />} /></Routes>
          </NotificationProvider>
        </MemoryRouter>
      </UiProvider>
    )
    const { rerender } = render(app(null))
    act(() => {
      container.dispatchEvent(new MessageEvent('message', { data: { type: 'oilmill:notification-click', event: 'queue.updated', data: { event: 'queue.updated', id: 12 } } }))
    })
    await settled()
    expect(screen.getByTestId('where')).toHaveTextContent('/dashboard')

    rerender(app({ id: 5, username: 'e2e.tablet', role: 'tablet' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/queue'))
    expect(screen.getByTestId('where')).toHaveAttribute('data-focus', 'queue:12')
  })
})
