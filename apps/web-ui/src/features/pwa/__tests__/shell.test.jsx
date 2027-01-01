import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import { CHROME, IPHONE } from './pushBrowser'

const updateServiceWorker = vi.fn(async () => {})
let registerOptions = null
vi.mock('virtual:pwa-register', () => ({
  registerSW: (options) => {
    registerOptions = options
    return updateServiceWorker
  },
}))
let connectivity = { progress: null, items: [] }
vi.mock('../../../offline/ConnectivityProvider', () => ({ useConnectivity: () => connectivity }))
// the device's outbox, as the update reads it (pwa/register.js waitForIdleOutbox)
const outbox = vi.hoisted(() => {
  const listeners = new Set()
  return {
    current: { sending: 0, progress: null },
    summary: async () => outbox.current,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    change(next) {
      outbox.current = next
      listeners.forEach((listener) => listener())
    },
  }
})
vi.mock('../../../offline/runtime', () => ({ getOutbox: () => outbox }))
// a bundle older than the server of the tests below
vi.stubEnv('VITE_APP_VERSION', '0.3.0')

const { default: UpdateBanner } = await import('../UpdateBanner')
const { default: InstallMenuItem, InstallHelpModal } = await import('../InstallMenuItem')
const { offerUpdateFor, registerPwa, resetUpdateForTests } = await import('../../../pwa/register')
const { captureInstallPrompt, resetInstallForTests } = await import('../../../pwa/install')

afterEach(() => {
  resetUpdateForTests()
  resetInstallForTests()
  updateServiceWorker.mockClear()
  connectivity = { progress: null, items: [] }
  outbox.current = { sending: 0, progress: null }
  vi.restoreAllMocks()
})

describe('UpdateBanner', () => {
  const offerUpdate = () => {
    vi.stubGlobal('navigator', { serviceWorker: {}, onLine: true })
    registerPwa()
    act(() => registerOptions.onNeedRefresh())
  }

  it('shows nothing until a new version waits', () => {
    renderUi(<UpdateBanner />)
    expect(screen.queryByTestId('pwa-update-banner')).toBeNull()
  })

  it('waits while the outbox is sending', () => {
    connectivity = { progress: { done: 0, total: 2 }, items: [] }
    renderUi(<UpdateBanner />)
    offerUpdate()
    const button = screen.getByTestId('pwa-update-apply')
    expect(button).toBeDisabled()
    expect(button).toHaveTextContent('Invio in corso…')
  })

  it('updates on request with the outbox idle', async () => {
    renderUi(<UpdateBanner />)
    offerUpdate()
    expect(screen.getByTestId('pwa-update-banner')).toHaveTextContent('Nuova versione disponibile')
    const button = screen.getByTestId('pwa-update-apply')
    expect(button).toBeEnabled()
    expect(button).toHaveTextContent('Aggiorna')
    fireEvent.click(button)
    await waitFor(() => expect(updateServiceWorker).toHaveBeenCalledTimes(1))
  })

  it('without a service worker offers the newer server release the same way, and reloads once nothing is sent', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    registerPwa()
    const reload = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload })
    // the web serves another bundle than this page's: the reload would bring it
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<script type="module" src="/assets/index-NEW.js"></script>', { status: 200, headers: { 'Content-Type': 'text/html' } })))
    renderUi(<UpdateBanner />)
    expect(screen.queryByTestId('pwa-update-banner')).toBeNull()
    act(() => offerUpdateFor({ version: '0.3.1', commit: 'c45d1fd' }))
    expect(await screen.findByTestId('pwa-update-banner')).toHaveTextContent('Nuova versione disponibile')

    // another tab of the device is sending
    outbox.current = { sending: 1, progress: { done: 0, total: 1 } }
    fireEvent.click(screen.getByTestId('pwa-update-apply'))
    await act(async () => {})
    expect(reload).not.toHaveBeenCalled()
    act(() => outbox.change({ sending: 0, progress: null }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(updateServiceWorker).not.toHaveBeenCalled()
  })
})

describe('InstallMenuItem', () => {
  captureInstallPrompt()

  it('opens the browser dialog on Chromium and closes the menu', async () => {
    vi.stubGlobal('navigator', { userAgent: CHROME, maxTouchPoints: 0 })
    const onSelect = vi.fn()
    renderUi(<InstallMenuItem onSelect={onSelect} />)
    expect(screen.queryByTestId('pwa-install')).toBeNull()
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: vi.fn(async () => {}), userChoice: Promise.resolve({ outcome: 'dismissed' }) })
    act(() => { window.dispatchEvent(event) })
    fireEvent.click(screen.getByTestId('pwa-install'))
    expect(onSelect).toHaveBeenCalled()
    expect(event.prompt).toHaveBeenCalledTimes(1)
  })

  it('on iOS shows how to add the app to the Home Screen', () => {
    vi.stubGlobal('navigator', { userAgent: IPHONE, maxTouchPoints: 5 })
    renderUi(<><InstallMenuItem onSelect={vi.fn()} /><InstallHelpModal /></>)
    expect(screen.queryByTestId('pwa-install-ios')).toBeNull()
    fireEvent.click(screen.getByTestId('pwa-install'))
    // on the visible dialog, not on the modal's root (always "hidden" for the E2E)
    const help = screen.getByTestId('pwa-install-ios')
    expect(help).toHaveAttribute('role', 'dialog')
    expect(help).toHaveTextContent('Installa OilMill')
    expect(within(help).getByText('Tocca Condividi nella barra di Safari.')).toBeInTheDocument()
    expect(within(help).getByText('Scegli Aggiungi alla schermata Home.')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('pwa-install-ios-close'))
    expect(screen.queryByTestId('pwa-install-ios')).toBeNull()
  })

  it('is hidden where the app cannot be installed', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', maxTouchPoints: 0 })
    renderUi(<InstallMenuItem onSelect={vi.fn()} />)
    expect(screen.queryByTestId('pwa-install')).toBeNull()
  })
})
