import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import UiProvider from '../../ui/UiProvider'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import undoStore from '../../lib/undoStore'
import { writeTouchMode } from '../../hooks/useLayoutMode'
import { PUSH_PROMPT_DELAY_MS } from '../../features/pwa/PushPrompt'
import { ENABLED, IPHONE, pushBrowser, server } from '../../features/pwa/__tests__/pushBrowser'
import { registerPwa, resetUpdateForTests } from '../../pwa/register'
import { resetInstallForTests } from '../../pwa/install'

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))
const serviceWorker = vi.hoisted(() => ({ options: null }))
vi.mock('virtual:pwa-register', () => ({
  registerSW: (options) => {
    serviceWorker.options = options
    return async () => {}
  },
}))

import FullscreenLayout from '../FullscreenLayout'

const setWidth = (width) => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
const initialWidth = window.innerWidth

// The fullscreen views (tablet, forklift, TV): the page's title in the header, the undo, back,
// home, a key pad with the role's other pages, and the logout.
function renderAt(path, user, onLogout = vi.fn()) {
  render(
    <UiProvider env="test">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<FullscreenLayout branding={{ mill_name: 'Frantoio', mill_logo_url: '' }} landingPath="/tablet_customers" user={user} onLogout={onLogout} />}>
            <Route path="/tablet_customers" element={<p>vista tablet</p>} />
            <Route path="/weighings" element={<p>pesate</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </UiProvider>,
  )
  return onLogout
}

afterEach(() => {
  resetInstallForTests()
  window.localStorage.clear()
  setWidth(initialWidth)
  act(() => undoStore.clearLastAction())
})

describe('FullscreenLayout', () => {
  it("shows the page and the role's other pages as key pad tiles, never the current one", () => {
    setWidth(1280)
    renderAt('/tablet_customers', { role: 'forklift' })
    expect(screen.getByText('vista tablet')).toBeInTheDocument()
    expect(screen.getByText('Vista tablet')).toBeInTheDocument() // nav.tablet_customers in the header

    fireEvent.click(screen.getByTestId('fullscreen-nav-menu'))
    const keypad = screen.getByTestId('fullscreen-nav-keypad')
    expect(within(keypad).getByTestId('fullscreen-nav-weighings')).toHaveAttribute('href', '/weighings')
    expect(screen.queryByTestId('fullscreen-nav-tablet_customers')).not.toBeInTheDocument()
    expect(screen.queryByTestId('fullscreen-nav-queue')).not.toBeInTheDocument() // not the forklift's
    expect(screen.queryByTestId('fullscreen-nav-price_list')).not.toBeInTheDocument()
    expect(within(keypad).queryByTestId('fullscreen-logout')).not.toBeInTheDocument() // in the header

    fireEvent.click(screen.getByTestId('fullscreen-nav-weighings'))
    expect(screen.getByText('pesate')).toBeInTheDocument()
  })

  it('renders the page in its one main landmark, which carries the header height', () => {
    setWidth(1280)
    renderAt('/tablet_customers', { role: 'forklift' })
    const main = screen.getByRole('main')
    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(within(main).getByText('vista tablet')).toBeInTheDocument()
    expect(main.style.getPropertyValue('--app-header-height')).toBe('56px')
  })

  it('logs out from the header', () => {
    setWidth(1280)
    const onLogout = renderAt('/tablet_customers', { role: 'tablet' })
    fireEvent.click(screen.getByTestId('fullscreen-logout'))
    expect(onLogout).toHaveBeenCalledTimes(1)
  })

  it('has the undo of the last action in the header, without opening the menu', () => {
    setWidth(1280)
    act(() => undoStore.setLastAction({ type: 'status_change', page: 'queue', description: 'Riporta la partita n. 3 a «In coda»', undo: { endpoint: '/queue-tickets/undo/', body: { event_id: 7 } } }))
    renderAt('/tablet_customers', { role: 'tablet' })
    expect(screen.getByTestId('undo-button')).toBeEnabled()
    expect(screen.getByTestId('undo-button')).toHaveTextContent('Riporta la partita n. 3 a «In coda»')
  })

  it('offers "Installa app" in the key pad on an iPhone, with the Home Screen instructions', () => {
    setWidth(1440)
    vi.stubGlobal('navigator', { userAgent: IPHONE, platform: 'iPhone', maxTouchPoints: 5, language: 'it' })
    renderAt('/tablet_customers', { role: 'forklift' })
    fireEvent.click(screen.getByTestId('fullscreen-nav-menu'))
    const install = within(screen.getByTestId('fullscreen-nav-keypad')).getByTestId('fullscreen-install')
    expect(install).toHaveTextContent('Installa app')
    fireEvent.click(install)
    expect(screen.queryByTestId('fullscreen-nav-keypad')).not.toBeInTheDocument() // the menu closed
    expect(screen.getByTestId('pwa-install-ios')).toHaveTextContent('Aggiungi alla schermata Home')
  })

  it('has no "Installa app" in the key pad where the browser cannot install', () => {
    setWidth(1440)
    renderAt('/tablet_customers', { role: 'forklift' })
    fireEvent.click(screen.getByTestId('fullscreen-nav-menu'))
    expect(within(screen.getByTestId('fullscreen-nav-keypad')).getByTestId('fullscreen-nav-weighings')).toBeInTheDocument()
    expect(screen.queryByTestId('fullscreen-install')).not.toBeInTheDocument()
  })

  it('below 992 px moves back, home and logout into the key pad', () => {
    setWidth(800)
    const onLogout = renderAt('/tablet_customers', { role: 'tablet' })
    expect(screen.queryByTestId('fullscreen-logout')).not.toBeInTheDocument()
    expect(screen.getByTestId('undo-button')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('fullscreen-nav-menu'))
    const keypad = screen.getByTestId('fullscreen-nav-keypad')
    for (const subj of ['fullscreen-back', 'fullscreen-home', 'fullscreen-logout', 'fullscreen-nav-queue']) {
      expect(within(keypad).getByTestId(subj)).toBeInTheDocument()
    }
    fireEvent.click(within(keypad).getByTestId('fullscreen-logout'))
    expect(onLogout).toHaveBeenCalledTimes(1)
  })

  it('draws the logout tile\'s icon in the danger state\'s colour of the scheme, not a fixed shade', () => {
    setWidth(800)
    renderAt('/tablet_customers', { role: 'tablet' })
    fireEvent.click(screen.getByTestId('fullscreen-nav-menu'))
    const icon = within(screen.getByTestId('fullscreen-nav-keypad')).getByTestId('fullscreen-logout').querySelector('svg')
    expect(icon).toHaveAttribute('stroke', 'var(--app-text-danger)')
  })

  it('in touch mode gives the header buttons the touch size of the theme (48 px; measured by the E2E)', () => {
    setWidth(1280)
    act(() => writeTouchMode('on'))
    renderAt('/tablet_customers', { role: 'forklift' })
    for (const subj of ['fullscreen-back', 'fullscreen-home', 'fullscreen-nav-menu', 'fullscreen-logout', 'undo-button']) {
      expect(screen.getByTestId(subj).style.getPropertyValue('--button-height'), subj).toBe('calc(3rem * var(--mantine-scale))')
    }
  })

  // the forklift lands on this view: no shell, so the update and the push prompt live here too
  it('shows the forklift a waiting version and the push prompt, once', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      setWidth(1280)
      pushBrowser()
      server(ENABLED)
      registerPwa()
      act(() => serviceWorker.options.onNeedRefresh())
      const forklift = { id: 7, username: 'e2e.forklift', role: 'forklift' }
      renderAt('/tablet_customers', forklift)
      expect(screen.getByTestId('pwa-update-banner')).toHaveTextContent('Nuova versione disponibile')
      expect(screen.getByTestId('pwa-update-apply')).toBeEnabled()

      await act(() => vi.advanceTimersByTimeAsync(PUSH_PROMPT_DELAY_MS))
      fireEvent.click(await screen.findByTestId('pwa-push-prompt-dismiss'))
      expect(screen.queryByTestId('pwa-push-prompt-dismiss')).not.toBeInTheDocument()
      cleanup()

      renderAt('/tablet_customers', forklift)
      await act(() => vi.advanceTimersByTimeAsync(PUSH_PROMPT_DELAY_MS))
      expect(screen.queryByTestId('pwa-push-prompt-enable')).not.toBeInTheDocument()
      expect(screen.getByTestId('pwa-update-banner')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
      resetUpdateForTests()
    }
  })
})
