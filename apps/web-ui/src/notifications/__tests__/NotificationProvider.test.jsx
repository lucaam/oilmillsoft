import { act, fireEvent, render, waitFor } from '@testing-library/react'
import UiProvider from '../../ui/UiProvider'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { DATA_CHANGED_EVENT, RESYNC_EVENT } from '../../lib/api'
import { getNetworkState } from '../../offline/network'
import i18n from '../../i18n'
import { NotificationProvider, useNotificationContext } from '../NotificationProvider'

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
      <UiProvider env="test">
        <NotificationProvider user={{ id: 1, username: 'e2e.tablet', role: 'tablet' }} enabled>
          <span />
        </NotificationProvider>
      </UiProvider>,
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
      <UiProvider env="test">
        <NotificationProvider user={{ id: 1, username: 'e2e.office', role: 'office', notification_preferences: ['weighing.created'] }} enabled>
          <span />
        </NotificationProvider>
      </UiProvider>,
    )
    const [socket] = FakeSocket.instances
    act(() => socket.emit('open'))
    const payload = { event: 'weighing.created', id: 7, customer_number: '123', net_kg: '412.500', actor_id: 2 }
    act(() => socket.emit('message', { data: JSON.stringify(payload) }))
    expect(await findByText('Nuova pesata per il cliente 123: 412,5 kg')).toBeInTheDocument()
    unmount()
  })
})

// amministrazione-sian-pacchetti.md §1.4 and §2 E0: the `staff` group, for the STAFF only.
describe('NotificationProvider staff channel (/ws/staff/)', () => {
  const renderAs = (role, extra = {}) => {
    FakeSocket.instances = []
    vi.stubGlobal('WebSocket', FakeSocket)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({})))
    const view = render(
      <UiProvider env="test">
        <NotificationProvider user={{ id: 3, username: `e2e.${role}`, role, notification_preferences: ['queue.updated'], ...extra }} enabled>
          <span data-test-subj="child" />
        </NotificationProvider>
      </UiProvider>,
    )
    const channel = (path) => FakeSocket.instances.filter((socket) => socket.url.endsWith(path))
    return { ...view, channel }
  }
  const listen = (type) => {
    const events = []
    const listener = (event) => events.push(event.detail)
    window.addEventListener(type, listener)
    return { events, stop: () => window.removeEventListener(type, listener) }
  }

  it.each(['superuser', 'admin', 'office'])('opens it for %s, next to the operations channel, with an absolute URL', (role) => {
    const { channel, unmount } = renderAs(role)
    expect(channel('/ws/operations/')).toHaveLength(1)
    expect(channel('/ws/staff/')).toHaveLength(1)
    expect(channel('/ws/staff/')[0].url).toMatch(/^ws:\/\/.+\/ws\/staff\/$/)
    unmount()
    expect(FakeSocket.instances.every((socket) => socket.closed)).toBe(true)
  })

  it.each(['tablet', 'forklift', 'viewer'])('never opens it for %s', (role) => {
    const { channel, unmount } = renderAs(role)
    expect(channel('/ws/operations/')).toHaveLength(1)
    expect(channel('/ws/staff/')).toHaveLength(0)
    unmount()
  })

  it('forwards its events to the pages with their ids only, and shows no toast', () => {
    const changed = listen(DATA_CHANGED_EVENT)
    const { channel, container, unmount } = renderAs('office')
    const [staff] = channel('/ws/staff/')
    act(() => staff.emit('open'))
    act(() => staff.emit('message', { data: JSON.stringify({ event: 'oil_correction.requested', id: 5, batch_id: 31, ticket_id: 11, status: 'pending', actor_id: 9, note: 'not for the pages' }) }))
    act(() => staff.emit('message', { data: JSON.stringify({ event: 'credit.overdue', count: 3 }) }))
    expect(changed.events).toEqual([
      { event: 'oil_correction.requested', channel: 'staff', id: 5, batch_id: 31, ticket_id: 11, status: 'pending', actor_id: 9 },
      { event: 'credit.overdue', channel: 'staff', count: 3 },
    ])
    expect(document.querySelector('[data-test-subj="toast"]')).toBeNull()
    expect(container.querySelector('[data-test-subj="child"]')).toBeInTheDocument()
    changed.stop()
    unmount()
  })

  it('ignores a payload it cannot read, and keeps listening', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const changed = listen(DATA_CHANGED_EVENT)
    const { channel, unmount } = renderAs('admin')
    const [staff] = channel('/ws/staff/')
    act(() => staff.emit('open'))
    act(() => staff.emit('message', { data: 'not json' }))
    act(() => staff.emit('message', { data: JSON.stringify({ id: 4 }) }))
    act(() => staff.emit('message', { data: JSON.stringify({ event: 'stock.updated', tank_id: 2, movement_id: 8 }) }))
    expect(changed.events).toEqual([{ event: 'stock.updated', channel: 'staff', tank_id: 2, movement_id: 8 }])
    changed.stop()
    warn.mockRestore()
    unmount()
  })

  it('reconnects after a drop without touching the realtime indicator, then asks every page to reload', () => {
    const resync = listen(RESYNC_EVENT)
    const authLost = listen('oilmill:auth-lost')
    const { channel, unmount } = renderAs('office')
    const [operations] = channel('/ws/operations/')
    const [staff] = channel('/ws/staff/')
    act(() => operations.emit('open'))
    act(() => staff.emit('open'))
    expect(resync.events).toEqual([]) // the first open is the page's start

    act(() => staff.emit('close', { code: 4401 }))
    expect(getNetworkState().realtime).toBe('live') // the operations channel owns the indicator
    expect(authLost.events).toEqual([]) // and the session
    act(() => { window.dispatchEvent(new Event('online')) })
    const [, again] = channel('/ws/staff/')
    expect(again).toBeDefined()
    act(() => again.emit('open'))
    expect(resync.events).toEqual([{ source: 'staff_websocket' }])
    resync.stop()
    authLost.stop()
    unmount()
  })

  it('stops when the server refuses the role (4403), without signing the user out', () => {
    const authLost = listen('oilmill:auth-lost')
    const { channel, unmount } = renderAs('office')
    const [staff] = channel('/ws/staff/')
    act(() => staff.emit('open'))
    act(() => staff.emit('close', { code: 4403 }))
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(channel('/ws/staff/')).toHaveLength(1)
    expect(authLost.events).toEqual([])
    authLost.stop()
    unmount()
  })
})

function Where() {
  const location = useLocation()
  return <span data-test-subj="where">{`${location.pathname}${location.search}`}</span>
}

// WP-NOT (amministrazione-sian-pacchetti.md §7.3, §7.5): the office's toasts, by preference,
// with a generic text and a link; never a name or an amount in the history (localStorage).
describe('NotificationProvider office toasts (WP-NOT)', () => {
  const OFFICE_TYPES = ['credit.overdue', 'oil_correction.requested', 'reconciliation.digest']

  function renderOffice({ preferences = OFFICE_TYPES } = {}) {
    FakeSocket.instances = []
    window.localStorage.clear()
    vi.stubGlobal('WebSocket', FakeSocket)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({})))
    const user = { id: 3, username: 'e2e.office', role: 'office', notification_preferences: preferences }
    const view = render(
      <UiProvider env="test">
        <MemoryRouter initialEntries={['/dashboard']}>
          <NotificationProvider user={user} enabled>
            <Routes>
              <Route path="*" element={<Where />} />
            </Routes>
          </NotificationProvider>
        </MemoryRouter>
      </UiProvider>,
    )
    const staff = FakeSocket.instances.find((socket) => socket.url.endsWith('/ws/staff/'))
    act(() => staff.emit('open'))
    const send = (payload) => act(() => staff.emit('message', { data: JSON.stringify(payload) }))
    return { ...view, send }
  }

  it('shows "Correzione olio da confermare" and its link opens the queue', async () => {
    const { send, findByText, getByTestId, unmount } = renderOffice()
    send({ event: 'oil_correction.requested', id: 5, batch_id: 31, ticket_id: 11 })
    const title = await findByText('Correzione olio da confermare')
    expect(document.body).toHaveTextContent("Una correzione dell'olio attende la seconda conferma")
    fireEvent.click(title)
    await waitFor(() => expect(getByTestId('where')).toHaveTextContent('/queue'))
    unmount()
  })

  it('counts the overdue credits and links to the overdue filter', async () => {
    const { send, findByText, getByTestId, unmount } = renderOffice()
    send({ event: 'credit.overdue', count: 3 })
    const title = await findByText('Crediti scaduti')
    expect(document.body).toHaveTextContent('Nuovi crediti scaduti: 3')
    fireEvent.click(title)
    await waitFor(() => expect(getByTestId('where')).toHaveTextContent('/credits?status=overdue'))
    unmount()
  })

  // F5: a receipt link locked by wrong attempts; the office reissues it from the weighing
  it('tells a locked receipt link, from another user, and its link opens the weighings', async () => {
    const { send, findByText, getByTestId, unmount } = renderOffice({ preferences: ['portal.locked'] })
    // the backend's staff events carry the author: another user's, so it shows
    send({ event: 'portal.locked', weighing_id: 59, status: 'disabled', actor_id: 8 })
    const title = await findByText('Link di una ricevuta bloccato')
    expect(document.body).toHaveTextContent('Il link di una ricevuta è disattivato dopo troppi tentativi errati')
    fireEvent.click(title)
    await waitFor(() => expect(getByTestId('where')).toHaveTextContent('/weighings'))
    // what the history keeps: the weighing id and the state, for the link after a reload
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('oilmill_notifications:v2:3'))[0].payload)
      .toEqual({ event: 'portal.locked', weighing_id: 59, status: 'disabled' }))
    unmount()
  })

  it('shows nothing for a type the user switched off, for a synchronisation event, or for its own action', () => {
    const changed = []
    const listener = (event) => changed.push(event.detail.event)
    window.addEventListener(DATA_CHANGED_EVENT, listener)
    const { send, unmount } = renderOffice({ preferences: ['credit.overdue'] })
    send({ event: 'oil_correction.requested', id: 5, batch_id: 31, ticket_id: 11 })
    send({ event: 'credit.updated', id: 4 })
    send({ event: 'credit.overdue', count: 2, actor_id: 3 })
    expect(document.querySelector('[data-test-subj="toast"]')).toBeNull()
    expect(changed).toEqual(['oil_correction.requested', 'credit.updated', 'credit.overdue']) // the pages still refresh
    window.removeEventListener(DATA_CHANGED_EVENT, listener)
    unmount()
  })

  it('keeps the event and its counts only in the history, never the customer', async () => {
    const { send, findByText, unmount } = renderOffice({ preferences: ['payment.recorded'] })
    send({ event: 'payment.recorded', id: 9, customer_id: 77 })
    await findByText('Incasso registrato')
    await waitFor(() => expect(window.localStorage.getItem('oilmill_notifications:v2:3')).toContain('payment.recorded'))
    const stored = JSON.parse(window.localStorage.getItem('oilmill_notifications:v2:3'))
    expect(stored[0].eventType).toBe('payment.recorded')
    expect(stored[0].payload).toEqual({ event: 'payment.recorded' })
    // the generated id and the timestamp hold Date.now(), which may contain "77": leave them out
    const kept = stored.map(({ id: _id, createdAt: _createdAt, ...rest }) => rest)
    expect(JSON.stringify(kept)).not.toContain('customer_id')
    expect(JSON.stringify(kept)).not.toContain('77')
    unmount()
  })
})

// The websockets live as long as the provider: each event meets the user and the preferences of
// the latest render, never those of the moment its socket opened.
describe('NotificationProvider events and the latest render', () => {
  const toastTexts = () => [...document.querySelectorAll('[data-test-subj="toast"]')].map((node) => node.textContent)

  function Toggle({ type }) {
    const { togglePreference } = useNotificationContext()
    return <button type="button" data-test-subj="toggle" onClick={() => togglePreference(type)}>toggle</button>
  }

  function renderWith(user, toggleType = 'queue.created') {
    FakeSocket.instances = []
    window.localStorage.clear()
    vi.stubGlobal('WebSocket', FakeSocket)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({})))
    const tree = (current) => (
      <UiProvider env="test">
        <NotificationProvider user={current} enabled>
          <Toggle type={toggleType} />
        </NotificationProvider>
      </UiProvider>
    )
    const view = render(tree(user))
    const socket = (path) => FakeSocket.instances.find((candidate) => candidate.url.endsWith(path))
    act(() => socket('/ws/operations/').emit('open'))
    if (socket('/ws/staff/')) act(() => socket('/ws/staff/').emit('open'))
    const send = (path, payload) => act(() => socket(path).emit('message', { data: JSON.stringify(payload) }))
    return { ...view, send, rerenderWith: (next) => view.rerender(tree(next)) }
  }
  const office = (extra = {}) => ({ id: 3, username: 'e2e.office', role: 'office', notification_preferences: ['queue.created', 'credit.overdue'], ...extra })

  it('shows no operations toast for its own action or for a type switched off, and the pages still refresh', async () => {
    const changed = []
    const listener = (event) => changed.push(event.detail.event)
    window.addEventListener(DATA_CHANGED_EVENT, listener)
    const { send, unmount } = renderWith(office())
    send('/ws/operations/', { event: 'queue.created', id: 1, queue_number: 7, customer_number: 'C1', actor_id: 3 })
    send('/ws/operations/', { event: 'queue.updated', id: 1, queue_number: 7, status: 'milling', actor_id: 8 })
    send('/ws/operations/', { event: 'queue.created', id: 2, queue_number: 8, customer_number: 'C2', actor_id: 8 })
    await waitFor(() => expect(toastTexts()).toHaveLength(1))
    expect(toastTexts()[0]).toContain('Partita n. 8 creata per il cliente C2')
    expect(changed).toEqual(['queue.created', 'queue.updated', 'queue.created'])
    window.removeEventListener(DATA_CHANGED_EVENT, listener)
    unmount()
  })

  it('names the state a partita reached in words, never by its code', async () => {
    const { send, unmount } = renderWith(office({ notification_preferences: ['queue.updated'] }))
    send('/ws/operations/', { event: 'queue.updated', id: 1, customer_number: 'C1', queue_number: 7, status: 'milling', actor_id: 8 })
    await waitFor(() => expect(toastTexts()).toHaveLength(1))
    expect(toastTexts()[0]).toContain('Partita n. 7 aggiornata: In molitura')
    expect(toastTexts()[0]).not.toContain('milling')
    unmount()
  })

  it('names the state in English too', async () => {
    await i18n.changeLanguage('en')
    try {
      const { send, unmount } = renderWith(office({ notification_preferences: ['queue.updated'] }))
      send('/ws/operations/', { event: 'queue.updated', id: 1, customer_number: 'C1', queue_number: 7, status: 'milling', actor_id: 8 })
      await waitFor(() => expect(toastTexts()).toHaveLength(1))
      expect(toastTexts()[0]).toContain('Batch #7 updated: Milling')
      unmount()
    } finally {
      await i18n.changeLanguage('it')
    }
  })

  it('shows the code of a state it does not know, never a translation key', async () => {
    const { send, unmount } = renderWith(office({ notification_preferences: ['queue.updated'] }))
    send('/ws/operations/', { event: 'queue.updated', id: 1, customer_number: 'C1', queue_number: 7, status: 'resting', actor_id: 8 })
    await waitFor(() => expect(toastTexts()).toHaveLength(1))
    expect(toastTexts()[0]).toContain('Partita n. 7 aggiornata: resting')
    expect(toastTexts()[0]).not.toContain('queue.status')
    unmount()
  })

  it('names the mill\'s own partita without a customer', async () => {
    const { send, unmount } = renderWith(office())
    send('/ws/operations/', { event: 'queue.created', id: 4, customer_number: null, queue_number: 5, status: 'queued', actor_id: 8 })
    await waitFor(() => expect(toastTexts()).toHaveLength(1))
    expect(toastTexts()[0]).toContain('Partita n. 5 creata, conto proprio')
    expect(toastTexts()[0]).not.toContain('cliente')
    unmount()
  })

  it('never calls a customer\'s partita «conto proprio» for a blank number: only null marks the mill\'s own', async () => {
    const { send, unmount } = renderWith(office())
    send('/ws/operations/', { event: 'queue.created', id: 6, customer_number: '', queue_number: 6, status: 'queued', actor_id: 8 })
    await waitFor(() => expect(toastTexts()).toHaveLength(1))
    expect(toastTexts()[0]).toContain('Partita n. 6 creata per il cliente')
    expect(toastTexts()[0]).not.toContain('conto proprio')
    unmount()
  })

  it('names a customer by its code and a weighing by «n.», with or without its customer', async () => {
    const created = '2026-11-25T10:00:00+01:00'
    const { send, unmount } = renderWith(office({ notification_preferences: ['customer.created', 'customer.updated', 'weighing.updated'] }))
    send('/ws/operations/', { event: 'customer.created', id: 4, customer_number: 'C0042', created_at: created, actor_id: 8 })
    send('/ws/operations/', { event: 'customer.updated', id: 4, customer_number: 'C0042', created_at: created, actor_id: 8 })
    send('/ws/operations/', { event: 'weighing.updated', id: 9, customer_number: 'C0042', occurred_at: created, net_kg: '300.000', movement_type: 'in', actor_id: 8 })
    send('/ws/operations/', { event: 'weighing.updated', id: 10, customer_number: null, occurred_at: created, net_kg: '120.500', movement_type: 'in', actor_id: 8 })
    await waitFor(() => expect(toastTexts()).toHaveLength(4))
    const texts = toastTexts().join(' | ')
    expect(texts).toContain('Cliente C0042 aggiunto')
    expect(texts).toContain('Cliente C0042 aggiornato')
    expect(texts).toContain('Pesata n. 9 aggiornata per il cliente C0042: 300 kg')
    expect(texts).toContain('Pesata n. 10 aggiornata: 120,5 kg')
    expect(texts).not.toContain('#')
    unmount()
  })

  it('reads a preference switched off after the operations socket opened', async () => {
    const { send, getByTestId, unmount } = renderWith(office())
    send('/ws/operations/', { event: 'queue.created', id: 1, queue_number: 7, customer_number: 'C1', actor_id: 8 })
    await waitFor(() => expect(toastTexts()).toHaveLength(1))
    fireEvent.click(getByTestId('toggle')) // queue.created off
    send('/ws/operations/', { event: 'queue.created', id: 2, queue_number: 8, customer_number: 'C2', actor_id: 8 })
    send('/ws/staff/', { event: 'credit.overdue', count: 2, actor_id: 8 })
    await waitFor(() => expect(toastTexts()).toHaveLength(2))
    expect(toastTexts().join(' ')).not.toContain('Partita n. 8')
    expect(toastTexts().join(' ')).toContain('Nuovi crediti scaduti: 2')
    unmount()
  })

  it('reads a preference switched off after the staff socket opened', async () => {
    const { send, getByTestId, unmount } = renderWith(office(), 'credit.overdue')
    fireEvent.click(getByTestId('toggle')) // credit.overdue off
    send('/ws/staff/', { event: 'credit.overdue', count: 4, actor_id: 8 })
    send('/ws/operations/', { event: 'queue.created', id: 3, queue_number: 9, customer_number: 'C3', actor_id: 8 })
    await waitFor(() => expect(toastTexts()).toHaveLength(1))
    expect(toastTexts()[0]).toContain('Partita n. 9 creata per il cliente C3')
    unmount()
  })

  it('takes the user of the latest render as the author to skip', async () => {
    const { send, rerenderWith, unmount } = renderWith(office())
    rerenderWith(office({ id: 4, username: 'e2e.office2' }))
    send('/ws/operations/', { event: 'queue.created', id: 1, queue_number: 7, customer_number: 'C1', actor_id: 4 })
    send('/ws/staff/', { event: 'credit.overdue', count: 5, actor_id: 4 })
    send('/ws/operations/', { event: 'queue.created', id: 2, queue_number: 8, customer_number: 'C2', actor_id: 3 })
    send('/ws/staff/', { event: 'credit.overdue', count: 6, actor_id: 3 })
    await waitFor(() => expect(toastTexts()).toHaveLength(2))
    expect(toastTexts().join(' ')).toContain('Partita n. 8 creata per il cliente C2')
    expect(toastTexts().join(' ')).toContain('Nuovi crediti scaduti: 6')
    unmount()
  })
})
