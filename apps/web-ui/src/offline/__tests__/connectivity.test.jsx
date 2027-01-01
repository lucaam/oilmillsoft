import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import UiProvider from '../../ui/UiProvider'
import { Button } from '@mantine/core'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { RESYNC_EVENT } from '../../lib/api'
import { ConnectivityProvider, useConnectivity } from '../ConnectivityProvider'
import OnlineOnly from '../OnlineOnly'
import SyncBanner from '../SyncBanner'
import SyncIndicator from '../SyncIndicator'
import { objectStore } from '../db'
import { uuidv4 } from '../ids'
import { afterLogout, beforeLogout } from '../logoutGuard'
import { reportNetworkFailure } from '../network'
import { TTL_MS } from '../outbox'
import { bindReadCacheUser, saveSnapshot } from '../readCache'
import { getOutbox } from '../runtime'
import { useOfflineOperation } from '../useOfflineOperation'

// a bundle of a release (lib/appVersion.js reads it once, at import)
vi.hoisted(() => vi.stubEnv('VITE_APP_VERSION', '0.3.0'))

const TABLET = { id: 1, username: 'e2e.tablet', role: 'tablet' }
const json = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })

function stubApi(routes = {}) {
  const fetchMock = vi.fn(async (url, options = {}) => {
    const path = String(url).replace('/api/v1', '')
    const handler = routes[`${options.method || 'GET'} ${path}`] ?? routes[path]
    if (handler) return typeof handler === 'function' ? handler(options) : json(handler)
    if (path === '/auth/state/') return json({ authenticated: true, has_users: true, user: TABLET })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function goOffline() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  act(() => { window.dispatchEvent(new Event('offline')) })
}

function goOnline() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  act(() => { window.dispatchEvent(new Event('online')) })
}

function Probe() {
  const { status, online, pending, conflicts } = useConnectivity()
  return <output data-test-subj="connectivity">{JSON.stringify({ status, online, pending, conflicts })}</output>
}

function renderApp(children = null, { user = TABLET, refreshUser = vi.fn() } = {}) {
  render(
    <UiProvider env="test">
      <MemoryRouter>
        <ConnectivityProvider user={user} refreshUser={refreshUser}>
          <SyncIndicator />
          <SyncBanner />
          <Probe />
          {children}
        </ConnectivityProvider>
      </MemoryRouter>
    </UiProvider>,
  )
  return { refreshUser }
}

const connectivity = () => JSON.parse(screen.getByTestId('connectivity').textContent)

async function addOperation(overrides = {}) {
  return getOutbox().add({
    id: uuidv4(),
    userId: TABLET.id,
    type: 'queue.set_status',
    resource: 'ticket:7',
    dependsOn: [],
    request: { method: 'POST', path: '/queue-tickets/7/set-status/', body: { status: 'milling', expect_status: 'queued' }, ifMatch: null },
    label: { key: 'offline.ops.set_status', params: { number: 12, status: 'milling' } },
    personal: false,
    createdAt: Date.now(),
    queuedAt: '2026-11-12T10:00:00.000+01:00',
    expiresAt: Date.now() + TTL_MS,
    ...overrides,
  })
}

describe('connectivity without the provider', () => {
  it('reads online, with nothing waiting, and shows no banner', () => {
    render(<UiProvider env="test"><Probe /><SyncBanner /><SyncIndicator /></UiProvider>)
    expect(connectivity()).toEqual({ status: 'online', online: true, pending: 0, conflicts: 0 })
    expect(screen.queryByTestId('sync-banner')).not.toBeInTheDocument()
    expect(screen.getByTestId('sync-indicator')).toHaveTextContent('Online')
  })
})

describe('ConnectivityProvider', () => {
  it('shows offline in the header and the banner, then online again with a resync (I1)', async () => {
    stubApi()
    const resync = vi.fn()
    window.addEventListener(RESYNC_EVENT, resync)
    renderApp()
    expect(screen.getByTestId('sync-indicator')).toHaveTextContent('Online')
    expect(screen.queryByTestId('sync-banner')).not.toBeInTheDocument()

    goOffline()
    expect(connectivity()).toMatchObject({ status: 'offline', online: false })
    expect(screen.getByTestId('sync-indicator')).toHaveTextContent('Offline')
    expect(screen.getByTestId('sync-banner')).toHaveTextContent('Connessione assente')
    expect(screen.getByTestId('sync-banner')).toHaveTextContent('Cancellazioni, prezzi, impostazioni e avvisi ai clienti non sono disponibili.')

    goOnline()
    await waitFor(() => expect(screen.queryByTestId('sync-banner')).not.toBeInTheDocument())
    expect(screen.getByTestId('sync-indicator')).toHaveTextContent('Online')
    expect(resync).toHaveBeenCalledTimes(1)
    window.removeEventListener(RESYNC_EVENT, resync)
  })

  it('says "server unreachable" when the API does not answer, and recovers with the probe (I2)', async () => {
    const fetchMock = stubApi()
    renderApp()
    act(() => reportNetworkFailure('network'))
    expect(screen.getByTestId('sync-indicator')).toHaveTextContent('Server non raggiungibile')
    expect(screen.getByTestId('sync-banner')).toHaveTextContent('Server non raggiungibile')

    fireEvent.click(screen.getByTestId('sync-indicator'))
    fireEvent.click(await screen.findByTestId('sync-indicator-probe'))
    await waitFor(() => expect(screen.getByTestId('sync-indicator')).toHaveTextContent('Online'))
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/v1/auth/state/')).toBe(true)
  })

  it('re-reads the user once when a probe finds the server on a newer release (an upgrade while cut off)', async () => {
    let app = { version: '0.3.0', commit: '' }
    let probes = 0
    stubApi({ '/auth/state/': () => {
      probes += 1
      return json({ authenticated: true, has_users: true, user: TABLET, app })
    } })
    let probeNow = null
    function ProbeNow() {
      probeNow = useConnectivity().probeNow
      return null
    }
    // useCurrentUser's: true once the server answered
    const { refreshUser } = renderApp(<ProbeNow />, { refreshUser: vi.fn(async () => true) })
    await act(() => probeNow())
    expect(probes).toBe(1)
    expect(refreshUser).not.toHaveBeenCalled()

    app = { version: '0.3.1', commit: 'c45d1fd' }
    await act(() => probeNow())
    expect(refreshUser).toHaveBeenCalledTimes(1)
    // the same release again: useCurrentUser already has it
    await act(() => probeNow())
    expect(probes).toBe(3)
    expect(refreshUser).toHaveBeenCalledTimes(1)
  })

  it('keeps the re-read for a newer release when the first one does not reach the server', async () => {
    stubApi({ '/auth/state/': () => json({ authenticated: true, has_users: true, user: TABLET, app: { version: '0.3.1', commit: 'c45d1fd' } }) })
    let probeNow = null
    function ProbeNow() {
      probeNow = useConnectivity().probeNow
      return null
    }
    const refreshUser = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
    renderApp(<ProbeNow />, { refreshUser })
    await act(() => probeNow())
    expect(refreshUser).toHaveBeenCalledTimes(1)
    await act(() => probeNow())
    expect(refreshUser).toHaveBeenCalledTimes(2)
    await act(() => probeNow())
    expect(refreshUser).toHaveBeenCalledTimes(2)
  })

  it('counts the operations waiting, lists them by number and discards one after a confirmation', async () => {
    stubApi()
    goOffline()
    renderApp()
    await act(async () => { await addOperation() })
    await waitFor(() => expect(screen.getByTestId('sync-indicator')).toHaveTextContent('Offline · 1 in attesa'))

    fireEvent.click(screen.getByTestId('sync-banner-open-outbox'))
    const flyout = await screen.findByTestId('outbox-flyout')
    expect(flyout).toHaveTextContent('Partita n. 12 → In molitura')
    expect(flyout).toHaveTextContent('In attesa di invio')

    fireEvent.click(screen.getByTestId('outbox-discard'))
    const confirm = await screen.findByTestId('outbox-discard-confirm')
    expect(confirm.ownerDocument.activeElement).toHaveTextContent('Annulla') // the safe choice has the focus
    fireEvent.click(screen.getByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(screen.getByTestId('outbox-flyout')).toHaveTextContent('Nessuna operazione in attesa.'))
    expect(await getOutbox().all()).toEqual([])
  })

  it("counts another user's operations without showing them", async () => {
    stubApi()
    goOffline()
    renderApp()
    await act(async () => { await addOperation({ userId: 2 }) })
    fireEvent.click(screen.getByTestId('sync-indicator'))
    expect(await screen.findByTestId('sync-indicator-other-users')).toHaveTextContent("1 operazione di un altro utente su questo dispositivo.")
    expect(connectivity().pending).toBe(0)
  })

  it('says the data on screen are cached until the page saves fresh ones', async () => {
    stubApi()
    renderApp()
    bindReadCacheUser(TABLET.id)
    await saveSnapshot('queue', [])
    const { loadSnapshot } = await import('../readCache')
    await act(async () => { await loadSnapshot('queue') })
    expect(screen.getByTestId('sync-banner')).toHaveTextContent(/Dati delle \d\d:\d\d, non aggiornati\./)
    await act(async () => { await saveSnapshot('queue', []) })
    expect(screen.queryByTestId('sync-banner')).not.toBeInTheDocument()
  })
})

describe('review fixes in the UI', () => {
  it('"Riprova" after network failures sends again with the SAME Idempotency-Key (ALTO 2)', async () => {
    const fetchMock = stubApi({ 'POST /weighings/manual/': json({ id: 7, version: 1 }, 201) })
    renderApp()
    const created = await act(async () => addOperation({ type: 'weighing.create_manual', resource: 'weighing:op:1', request: { method: 'POST', path: '/weighings/manual/', body: { customer_id: 3, gross_kg: '400' }, ifMatch: null }, label: { key: 'offline.ops.create_weighing', params: { customer: 'C0003', kg: '400' } } }))
    await act(async () => {
      await getOutbox().setItem(created.id, { state: 'failed', retriable: true, everSent: true, attempts: 20, lastError: { status: 0, code: 'network', fields: [] } })
    })
    fireEvent.click(await screen.findByTestId('sync-banner-open-outbox'))
    fireEvent.click(await screen.findByTestId('outbox-retry'))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/weighings/manual/'))).toBe(true))
    const [, options] = fetchMock.mock.calls.find(([url]) => url.endsWith('/weighings/manual/'))
    expect(options.headers['Idempotency-Key']).toBe(created.id)
  })

  it("clears the previous user's snapshots when another user signs in without a logout (BASSO 10)", async () => {
    stubApi()
    const view = (user) => (
      <UiProvider env="test">
        <MemoryRouter>
          <ConnectivityProvider user={user} refreshUser={vi.fn()}><Probe /></ConnectivityProvider>
        </MemoryRouter>
      </UiProvider>
    )
    const { rerender } = render(view(TABLET))
    await act(async () => { await saveSnapshot('queue', []) })
    expect((await objectStore('snapshots').getAll()).map((record) => record.key)).toEqual(['1:queue'])
    rerender(view(null)) // the session expired
    rerender(view({ id: 2, username: 'e2e.office', role: 'office' })) // someone else signs in
    await waitFor(async () => expect(await objectStore('snapshots').getAll()).toEqual([]))
  })
})

describe('OnlineOnly', () => {
  it('disables its action offline, keeps its data-test-subj and writes the reason', () => {
    stubApi()
    renderApp(<OnlineOnly><Button data-test-subj="weighing-delete" onClick={vi.fn()}>Elimina</Button></OnlineOnly>)
    expect(screen.getByTestId('weighing-delete')).toBeEnabled()
    goOffline()
    expect(screen.getByTestId('weighing-delete')).toBeDisabled()
    expect(screen.getByTestId('weighing-delete-offline-reason')).toHaveTextContent('Non disponibile offline')
  })

  it('names the reason of a child without a subject, takes a reason of its own, and can leave the reason out', () => {
    stubApi()
    renderApp(
      <>
        <OnlineOnly><Button onClick={vi.fn()}>Salva</Button></OnlineOnly>
        <OnlineOnly reason="Serve la bilancia in linea"><Button data-test-subj="scale-read" onClick={vi.fn()}>Leggi</Button></OnlineOnly>
        <OnlineOnly showReason={false}><Button data-test-subj="price-edit" onClick={vi.fn()}>Prezzo</Button></OnlineOnly>
      </>,
    )
    expect(screen.queryByTestId('online-only-reason')).toBeNull()
    goOffline()
    expect(screen.getByRole('button', { name: 'Salva' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Salva' })).toHaveAttribute('title', 'Non disponibile offline')
    expect(screen.getByTestId('online-only-reason')).toHaveTextContent('Non disponibile offline')
    expect(screen.getByTestId('scale-read')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByTestId('scale-read-offline-reason')).toHaveTextContent('Serve la bilancia in linea')
    expect(screen.getByTestId('price-edit')).toBeDisabled()
    expect(screen.getByTestId('price-edit')).toHaveAttribute('title', 'Non disponibile offline')
    expect(screen.queryByTestId('price-edit-offline-reason')).toBeNull()
  })
})

describe('useOfflineOperation', () => {
  function Start() {
    const { submit, busy } = useOfflineOperation()
    return <Button data-test-subj="start" loading={busy} onClick={() => submit('queue.set_status', { ticketId: 7, status: 'milling', queueNumber: 12 })}>Avvia</Button>
  }

  it('submits for the signed-in user, once per click while busy', async () => {
    let answer
    const fetchMock = stubApi({ 'POST /queue-tickets/7/set-status/': () => new Promise((resolve) => { answer = resolve }) })
    renderApp(<Start />)
    fireEvent.click(screen.getByTestId('start'))
    fireEvent.click(screen.getByTestId('start'))
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/set-status/'))).toHaveLength(1))
    const [, options] = fetchMock.mock.calls.find(([url]) => url.endsWith('/set-status/'))
    expect(options.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    await act(async () => { answer(json({ status: 'milling', ticket_id: 7, event_id: 1 })) })
    await waitFor(() => expect(screen.getByTestId('start')).toBeEnabled())
  })
})

describe('logout guard', () => {
  it('refuses the logout offline, with an explanation', async () => {
    stubApi()
    renderApp()
    goOffline()
    let decided
    act(() => { beforeLogout({ user: TABLET }).then((value) => { decided = value }) })
    expect(await screen.findByTestId('logout-offline-modal')).toHaveTextContent('Uscita non disponibile offline')
    fireEvent.click(screen.getByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(decided).toBe(false))
  })

  it('lets the user stay, keep the operations for the next login, or delete them', async () => {
    // the server answers but refuses for now (500): the operation keeps waiting
    stubApi({ 'POST /queue-tickets/7/set-status/': () => json({}, 500) })
    renderApp()
    await act(async () => { await addOperation() })
    const ask = async () => {
      let decided
      act(() => { beforeLogout({ user: TABLET }).then((value) => { decided = value }) })
      await screen.findByTestId('logout-pending-modal')
      return () => decided
    }
    let decision = await ask()
    expect(document.activeElement).toBe(screen.getByTestId('logout-pending-cancel'))
    fireEvent.click(screen.getByTestId('logout-pending-cancel'))
    await waitFor(() => expect(decision()).toBe(false))

    decision = await ask()
    fireEvent.click(screen.getByTestId('logout-pending-keep'))
    await waitFor(() => expect(decision()).toBe(true))
    expect(await getOutbox().all()).toHaveLength(1)

    decision = await ask()
    fireEvent.click(screen.getByTestId('logout-pending-discard'))
    await waitFor(() => expect(decision()).toBe(true))
    expect(await getOutbox().all()).toEqual([])
  })

  it("clears after the logout the user's snapshots, personal operations and sent ones, keeping the others", async () => {
    bindReadCacheUser(TABLET.id)
    await saveSnapshot('queue', [])
    const kept = await addOperation()
    await addOperation({ resource: 'customer:4', personal: true, request: { method: 'PATCH', path: '/customers/4/', body: { phone: '333' }, ifMatch: 1 } })
    await objectStore('outbox').put({ ...(await addOperation({ resource: 'ticket:9' })), state: 'done', doneAt: Date.now() })
    await afterLogout({ user: TABLET })
    expect((await getOutbox().all()).map((item) => item.id)).toEqual([kept.id])
    expect(await objectStore('snapshots').getAll()).toEqual([])
  })
})

describe('ConflictModal', () => {
  const TICKET = { id: 7, status: 'completed', allowed_transitions: ['milling', 'collected'], updated_at: '2026-11-12T10:06:00+01:00', batch: { id: 4, version: 3, oil_liters: '50.0' }, customer: { full_name: 'Mario Rossi' } }

  async function conflict() {
    const item = await addOperation()
    await getOutbox().setItem(item.id, { state: 'conflict', everSent: true, attempts: 1, lastError: { status: 409, code: 'stale_status', fields: [] } })
    return item
  }

  it("shows the server's version and keeps it by default: the operation is discarded", async () => {
    stubApi({ '/queue-tickets/7/': TICKET })
    goOnline()
    renderApp()
    await act(async () => { await conflict() })
    fireEvent.click(await screen.findByTestId('sync-banner-resolve'))
    await waitFor(() => expect(screen.getByTestId('conflict-server')).toHaveTextContent('Ora sul server: Pronta'))
    const modal = screen.getByTestId('conflict-modal')
    expect(modal).toHaveTextContent('Partita n. 12 → In molitura')
    expect(modal).toHaveTextContent('Lo stato della partita è cambiato nel frattempo.')
    expect(document.getElementById('conflict-choice-server')).toBeChecked()
    expect(document.activeElement).toBe(document.getElementById('conflict-choice-server'))
    fireEvent.click(screen.getByTestId('conflict-confirm'))
    await waitFor(() => expect(screen.queryByTestId('conflict-modal')).not.toBeInTheDocument())
    expect(await getOutbox().all()).toEqual([])
  })

  it('applies mine with a new key and the current state as precondition', async () => {
    const fetchMock = stubApi({
      '/queue-tickets/7/': TICKET,
      'POST /queue-tickets/7/set-status/': json({ status: 'milling', ticket_id: 7, event_id: 5 }),
    })
    renderApp()
    const item = await act(async () => conflict())
    act(() => { window.dispatchEvent(new Event('online')) })
    fireEvent.click(await screen.findByTestId('sync-banner-resolve'))
    await screen.findByTestId('conflict-server')
    expect(screen.getByTestId('conflict-modal')).toHaveTextContent('porta la partita da Pronta a In molitura')
    fireEvent.click(document.getElementById('conflict-choice-mine'))
    fireEvent.click(screen.getByTestId('conflict-confirm'))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/set-status/'))).toBe(true))
    const [, options] = fetchMock.mock.calls.find(([url]) => url.endsWith('/set-status/'))
    expect(JSON.parse(options.body)).toMatchObject({ status: 'milling', expect_status: 'completed' })
    expect(options.headers['Idempotency-Key']).not.toBe(item.id)
  })
})
