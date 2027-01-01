import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import UiProvider from '../../ui/UiProvider'
import { afterEach, describe, expect, it, vi } from 'vitest'
import undoStore from '../../lib/undoStore'
import i18n from '../../i18n'
import { writeTouchMode } from '../../hooks/useLayoutMode'

const toasts = []
vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

// the device's connectivity (WP3 implements the provider with the same API)
const connectivity = vi.hoisted(() => ({ current: { status: 'online', online: true, pending: 0, conflicts: 0 } }))
vi.mock('../../offline/ConnectivityProvider', () => ({ useConnectivity: () => connectivity.current }))

import UndoButton, { undoAction } from '../UndoButton'

const action = (description = 'Ripristina cliente C0001', page = 'customers') => ({
  type: 'customer_edit', page, description,
  undo: { endpoint: '/customers/1/', method: 'PATCH', body: { mobile: '' } },
})

const setWidth = (width) => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
const initialWidth = window.innerWidth

function renderButton(currentPage = 'customers') {
  return render(<UiProvider env="test"><UndoButton currentPage={currentPage} /></UiProvider>)
}

const okResponse = () => ({ ok: true, status: 200, json: async () => ({}) })

afterEach(() => {
  toasts.length = 0
  connectivity.current = { status: 'online', online: true, pending: 0, conflicts: 0 }
  act(() => undoStore.clearLastAction())
  act(() => undoStore.bindUser(null))
  window.localStorage.clear()
  setWidth(initialWidth)
})

describe('UndoButton', () => {
  it('sends the registered undo request and clears it on success', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse())
    vi.stubGlobal('fetch', fetchMock)
    act(() => undoStore.setLastAction(action()))
    renderButton()
    fireEvent.click(screen.getByTestId('undo-button'))
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/customers/1/')
    expect(options.method).toBe('PATCH')
    expect(JSON.parse(options.body)).toEqual({ mobile: '' })
    expect(toasts).toEqual([expect.objectContaining({ title: 'Azione annullata', text: 'Ripristina cliente C0001', color: 'success' })])
    expect(screen.getByTestId('undo-button')).toBeDisabled()
  })

  it('drops an undo the server refuses (the record changed) and says why', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({ detail: 'Il ticket è cambiato.' }) }))
    act(() => undoStore.setLastAction(action()))
    renderButton()
    fireEvent.click(screen.getByTestId('undo-button'))
    await waitFor(() => expect(toasts).toHaveLength(1))
    expect(toasts[0].title).toBe('Il ticket è cambiato.')
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('sends If-Match with the version the action left, and none without it', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse())
    vi.stubGlobal('fetch', fetchMock)
    const versioned = { ...action(), undo: { ...action().undo, ifMatch: 7 } }
    await undoAction(versioned, { online: true, currentPage: 'customers', addToast: () => {}, t: i18n.t.bind(i18n) })
    expect(fetchMock.mock.calls[0][1].headers['If-Match']).toBe('"7"')
    await undoAction(action(), { online: true, currentPage: 'customers', addToast: () => {}, t: i18n.t.bind(i18n) })
    expect(fetchMock.mock.calls[1][1].headers).not.toHaveProperty('If-Match')
  })

  it('drops the undo on 412 (changed by someone else since) with its own message, overwriting nothing', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 412, json: async () => ({ detail: 'Versione cambiata.', code: 'version_mismatch', current_version: 9 }) })
    vi.stubGlobal('fetch', fetchMock)
    act(() => undoStore.setLastAction({ ...action(), undo: { ...action().undo, ifMatch: 7 } }))
    renderButton()
    fireEvent.click(screen.getByTestId('undo-button'))
    await waitFor(() => expect(toasts).toHaveLength(1))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(toasts[0]).toMatchObject({ title: expect.stringMatching(/modificati da qualcun altro/), text: 'Ripristina cliente C0001', color: 'warning' })
    expect(undoStore.getLastAction()).toBeNull()
    expect(screen.getByTestId('undo-button')).toBeDisabled()
  })

  it('keeps the undo for a retry when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    act(() => undoStore.setLastAction(action()))
    renderButton()
    fireEvent.click(screen.getByTestId('undo-button'))
    await waitFor(() => expect(toasts).toHaveLength(1))
    expect(undoStore.getLastAction()?.description).toBe('Ripristina cliente C0001')
    expect(screen.getByTestId('undo-button')).toBeEnabled()
  })

  it('never clears an action registered while the undo was running', async () => {
    let resolve
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise((done) => { resolve = done })))
    act(() => undoStore.setLastAction(action('first')))
    renderButton()
    fireEvent.click(screen.getByTestId('undo-button'))
    act(() => undoStore.setLastAction(action('second')))
    await act(async () => resolve(okResponse()))
    expect(undoStore.getLastAction()?.description).toBe('second')
  })

  it('says what it undoes in the button, and is disabled with nothing to undo', async () => {
    renderButton()
    const button = screen.getByTestId('undo-button')
    expect(button).toBeDisabled()
    // not the «Annulla» of a form: the last action
    expect(button).toHaveTextContent(/^Annulla ultima azione$/)
    act(() => undoStore.setLastAction(action()))
    expect(button).toBeEnabled()
    // the description says the action: no «Annulla:» in front of it
    expect(button).toHaveTextContent(/^Ripristina cliente C0001$/)
    // read out, the name says it is the undo (a «Elimina il cliente …» alone sounds like a deletion)
    expect(button).toHaveAccessibleName('Annulla: Ripristina cliente C0001')
    // with a mouse, the whole text on hover (the label may be cut)
    fireEvent.mouseEnter(button.parentElement)
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Ripristina cliente C0001$/)
  })

  it('is disabled offline and says so', () => {
    connectivity.current = { status: 'offline', online: false, pending: 2, conflicts: 0 }
    act(() => undoStore.setLastAction(action()))
    renderButton()
    const button = screen.getByTestId('undo-button')
    expect(button).toBeDisabled()
    expect(button).toHaveTextContent('Annulla: non disponibile offline')
  })

  it('sends nothing offline even when its action runs, and keeps the undo for later', async () => {
    // the guard behind the disabled button: connectivity can drop between the render and the tap
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const registered = action()
    act(() => undoStore.setLastAction(registered))
    const pending = undoStore.getLastAction()
    const addToast = vi.fn()
    await expect(undoAction(pending, { online: false, currentPage: 'customers', addToast, t: i18n.t.bind(i18n) })).resolves.toBe('skipped')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(addToast).not.toHaveBeenCalled()
    expect(undoStore.getLastAction()).toBe(pending) // still there when the network is back

    // and the same action online is sent
    fetchMock.mockResolvedValue(okResponse())
    await expect(undoAction(pending, { online: true, currentPage: 'customers', addToast, t: i18n.t.bind(i18n) })).resolves.toBe('done')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('offline on touch and on the phone writes the reason in the button, with no tooltip to read', () => {
    connectivity.current = { status: 'offline', online: false, pending: 1, conflicts: 0 }
    act(() => writeTouchMode('on'))
    act(() => undoStore.setLastAction(action()))
    const { unmount } = renderButton()
    expect(screen.getByTestId('undo-button')).toBeDisabled()
    expect(screen.getByTestId('undo-button')).toHaveTextContent('Annulla: non disponibile offline')
    expect(screen.getByTestId('undo-offline-reason')).toHaveTextContent('Le attese si scartano dal pannello')
    unmount()

    setWidth(390)
    renderButton()
    expect(screen.getByTestId('undo-button')).toHaveTextContent('Annulla: offline')
    expect(screen.getByTestId('undo-offline-reason')).toBeVisible()
  })

  it("forgets the previous user's action after a logout and another login", () => {
    act(() => undoStore.bindUser('e2e.admin'))
    act(() => undoStore.setLastAction(action()))
    renderButton()
    expect(screen.getByTestId('undo-button')).toBeEnabled()
    act(() => undoStore.bindUser(null)) // logout
    act(() => undoStore.bindUser('e2e.office'))
    expect(screen.getByTestId('undo-button')).toBeDisabled()
  })

  it('undoes the last action from any page, and reloads only the page that registered it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse()))
    const refreshed = vi.fn()
    window.addEventListener('oilmill:refresh-current-page', refreshed)
    try {
      act(() => undoStore.setLastAction(action('Elimina l\'utente mario', 'users')))
      renderButton('queue')
      fireEvent.click(screen.getByTestId('undo-button'))
      await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
      expect(refreshed).not.toHaveBeenCalled() // the queue shows nothing the undo changed

      act(() => undoStore.setLastAction(action('Riporta la partita n. 3 a «Pronta»', 'queue')))
      fireEvent.click(screen.getByTestId('undo-button'))
      await waitFor(() => expect(refreshed).toHaveBeenCalledTimes(1))
      expect(refreshed.mock.calls[0][0].detail).toEqual({ page: 'queue', source: 'undo' })
    } finally {
      window.removeEventListener('oilmill:refresh-current-page', refreshed)
    }
  })

  it('on a phone shows the short word, named as the undo of the last action', () => {
    setWidth(390)
    renderButton()
    const button = screen.getByTestId('undo-button')
    expect(button).toHaveTextContent(/^Annulla$/)
    expect(button).toHaveAccessibleName('Annulla ultima azione')
  })

  it('on a phone shows the description in a popover and undoes only from there', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse())
    vi.stubGlobal('fetch', fetchMock)
    setWidth(390)
    act(() => undoStore.setLastAction(action()))
    renderButton()
    const button = screen.getByTestId('undo-button')
    expect(button).toHaveTextContent(/^Annulla$/) // no room for the description in the header
    expect(button).toHaveAccessibleName('Annulla: Ripristina cliente C0001')
    fireEvent.click(button)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await screen.findByTestId('undo-description')).toHaveTextContent('Ripristina cliente C0001')
    fireEvent.click(screen.getByTestId('undo-confirm'))
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('in touch mode has no tooltip-only information', () => {
    act(() => writeTouchMode('on'))
    act(() => undoStore.setLastAction(action()))
    renderButton()
    const button = screen.getByTestId('undo-button')
    expect(button).toHaveTextContent('Ripristina cliente C0001')
    // no hover on a touch screen: nothing is said only in a tooltip (the 48 px targets are E2E's)
    fireEvent.mouseEnter(button)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('in touch mode undoes with one tap when the description fits', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse())
    vi.stubGlobal('fetch', fetchMock)
    act(() => writeTouchMode('on'))
    act(() => undoStore.setLastAction(action()))
    renderButton()
    fireEvent.click(screen.getByTestId('undo-button'))
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('undo-confirm')).not.toBeInTheDocument()
  })

  it('in touch mode asks for confirmation, with the whole description, when the label is cut', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse())
    vi.stubGlobal('fetch', fetchMock)
    act(() => writeTouchMode('on'))
    const long = 'Riporta la partita n. 12 del cliente C0003 a «In coda», nella posizione precedente'
    act(() => undoStore.setLastAction(action(long)))
    renderButton()
    const button = screen.getByTestId('undo-button')
    // jsdom lays nothing out: the label as the browser measures it, cut by the ellipsis
    const text = screen.getByTestId('undo-label')
    Object.defineProperty(text, 'scrollWidth', { configurable: true, value: 420 })
    Object.defineProperty(text, 'clientWidth', { configurable: true, value: 210 })
    fireEvent.click(button)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await screen.findByTestId('undo-description')).toHaveTextContent(long)
    fireEvent.click(screen.getByTestId('undo-confirm'))
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
