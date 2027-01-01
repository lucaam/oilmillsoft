import { act, fireEvent, render, screen, within } from '@testing-library/react'
import UiProvider from '../../ui/UiProvider'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import undoStore from '../../lib/undoStore'
import { TOUCH_MODE_STORAGE_KEY, writeTouchMode } from '../../hooks/useLayoutMode'
import { resetInstallForTests } from '../../pwa/install'

// the bundle's release (lib/appVersion.js), «sviluppo» unless a test builds another one
const bundle = vi.hoisted(() => ({ version: 'sviluppo', commit: '' }))
vi.mock('../../lib/appVersion', async (importOriginal) => ({ ...(await importOriginal()), appVersion: bundle }))

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

import AppShell from '../AppShell'

const setWidth = (width) => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
const initialWidth = window.innerWidth

function renderShell(user, { page = 'queue', app = null } = {}) {
  return render(
    <UiProvider env="test">
      <MemoryRouter initialEntries={[`/${page}`]}>
        <Routes>
          <Route
            element={(
              <AppShell
                branding={{ mill_name: 'Frantoio', mill_logo_url: '' }}
                currentPage={page}
                user={user}
                app={app}
                error=""
                openPanel={vi.fn()}
                unreadCount={0}
                handleLogout={vi.fn()}
                colorMode="light"
                toggleColorMode={vi.fn()}
                onLanguageChange={vi.fn()}
              />
            )}
          >
            <Route path={`/${page}`} element={<p>pagina</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </UiProvider>,
  )
}

const TABLET = { username: 'e2e.tablet', role: 'tablet' }
const OFFICE = { username: 'e2e.office', role: 'office' }

afterEach(() => {
  Object.assign(bundle, { version: 'sviluppo', commit: '' })
  window.localStorage.clear()
  setWidth(initialWidth)
  act(() => undoStore.clearLastAction())
  resetInstallForTests()
})

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'

describe('AppShell', () => {
  it('starts the keyboard on a link past the header and the navigation, to the page', () => {
    setWidth(1440)
    renderShell(OFFICE)
    const skip = screen.getByRole('link', { name: 'Vai al contenuto' })
    expect(document.querySelector(FOCUSABLE)).toBe(skip)
    expect(skip).toHaveAttribute('data-test-subj', 'shell-skip-to-content')
    fireEvent.click(skip)
    const main = screen.getByRole('main')
    expect(main).toHaveFocus()
    expect(main).toHaveTextContent('pagina')
  })

  it('has the single undo in the header, neither in the sidebar nor in the user menu', () => {
    setWidth(1440)
    act(() => undoStore.setLastAction({ type: 'customer_create', page: 'customers', description: 'Elimina il cliente C0099', undo: { endpoint: '/customers/99/', method: 'DELETE' } }))
    renderShell(OFFICE)
    expect(screen.getAllByTestId('undo-button')).toHaveLength(1)
    expect(screen.getByTestId('undo-button')).toHaveTextContent('Elimina il cliente C0099')
    expect(within(screen.getByTestId('app-sidebar')).queryByTestId('undo-button')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('shell-user-menu'))
    expect(screen.getByTestId('shell-logout')).toBeInTheDocument()
    expect(screen.getAllByTestId('undo-button')).toHaveLength(1)
  })

  it('keeps the undo in the header on compact screens, next to the menu button', () => {
    setWidth(430)
    act(() => undoStore.setLastAction({ type: 'x', page: 'queue', description: 'Riporta la partita n. 3 a «In coda»', undo: { endpoint: '/queue-tickets/undo/' } }))
    renderShell(OFFICE)
    expect(screen.getByTestId('shell-nav-toggle')).toBeInTheDocument()
    expect(screen.queryByTestId('app-sidebar')).not.toBeInTheDocument()
    expect(screen.getByTestId('undo-button')).toBeEnabled()
  })

  it('starts with the sidebar closed for the milling tablet in touch mode, and opens it on request', () => {
    setWidth(1280)
    act(() => writeTouchMode('on'))
    renderShell(TABLET)
    expect(screen.queryByTestId('app-sidebar')).not.toBeInTheDocument()
    const toggle = screen.getByTestId('shell-sidebar-toggle')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle)
    expect(screen.getByTestId('app-sidebar')).toBeInTheDocument()
    const link = within(screen.getByTestId('app-sidebar')).getByTestId('shell-nav-item-queue')
    expect(link.tagName).toBe('A')
    expect(link).toHaveAttribute('aria-current', 'page')
  })

  it('keeps the sidebar open for the office and for the tablet without touch', () => {
    setWidth(1280)
    act(() => writeTouchMode('on'))
    const { unmount } = renderShell(OFFICE)
    expect(screen.getByTestId('app-sidebar')).toBeInTheDocument()
    unmount()
    act(() => writeTouchMode('off'))
    renderShell(TABLET)
    expect(screen.getByTestId('app-sidebar')).toBeInTheDocument()
    expect(within(screen.getByTestId('app-sidebar')).getByTestId('shell-nav')).toBeInTheDocument()
  })

  it('lets the user menu choose the touch mode of this device', () => {
    setWidth(1280)
    renderShell(TABLET)
    expect(screen.getByTestId('app-sidebar')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('shell-user-menu'))
    const select = screen.getByTestId('shell-touch-mode')
    expect(select).toHaveValue('auto')
    expect([...select.options].map((option) => option.textContent)).toEqual(['Automatica', 'Sempre attiva', 'Disattivata'])
    fireEvent.change(select, { target: { value: 'on' } })
    expect(window.localStorage.getItem(TOUCH_MODE_STORAGE_KEY)).toBe('on')
    expect(screen.queryByTestId('app-sidebar')).not.toBeInTheDocument() // the tablet's touch default
  })

  it('offers "Installa app" just before the guide on an iPhone, with the instructions outside the menu', () => {
    setWidth(430)
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', maxTouchPoints: 5, language: 'it' })
    renderShell(OFFICE)
    fireEvent.click(screen.getByTestId('shell-user-menu'))
    const install = screen.getByTestId('pwa-install')
    expect(install).toHaveTextContent('Installa app')
    expect(install.compareDocumentPosition(screen.getByTestId('shell-help')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(install)
    expect(screen.queryByTestId('shell-logout')).not.toBeInTheDocument() // the menu closed
    expect(screen.getByTestId('pwa-install-ios')).toHaveTextContent('Aggiungi alla schermata Home')
  })

  it('renders the page in its one main landmark, which carries the header height', () => {
    setWidth(1440)
    renderShell(OFFICE)
    const main = screen.getByRole('main')
    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(within(main).getByText('pagina')).toBeInTheDocument()
    expect(main.style.getPropertyValue('--app-header-height')).toBe('56px')
  })

  it('has no "Installa app" where the browser cannot install', () => {
    setWidth(1440)
    renderShell(OFFICE)
    fireEvent.click(screen.getByTestId('shell-user-menu'))
    expect(screen.getByTestId('shell-help')).toBeInTheDocument()
    expect(screen.queryByTestId('pwa-install')).not.toBeInTheDocument()
  })

  describe('the version in the user menu', () => {
    const versionLine = (app) => {
      setWidth(1440)
      renderShell(OFFICE, { app })
      fireEvent.click(screen.getByTestId('shell-user-menu'))
      return screen.getByTestId('shell-app-version')
    }

    it("is the server's release, with its commit", () => {
      Object.assign(bundle, { version: '0.3.0', commit: 'a0a0a0a' })
      const line = versionLine({ version: '0.3.1', commit: 'c45d1fd' })
      expect(line).toHaveTextContent(/^Versione 0\.3\.1 \(c45d1fd\)$/)
      // a line to read, not a control
      expect(line.tagName).toBe('P')
      expect(line.closest('button, a')).toBeNull()
    })

    it('has no parentheses without a commit', () => {
      Object.assign(bundle, { version: '0.3.0', commit: 'a0a0a0a' })
      expect(versionLine({ version: '0.3.1', commit: '' })).toHaveTextContent(/^Versione 0\.3\.1$/)
    })

    it("is the bundle's release while the server has not told its own (an offline start)", () => {
      Object.assign(bundle, { version: '0.3.0', commit: 'a0a0a0a' })
      expect(versionLine(null)).toHaveTextContent(/^Versione 0\.3\.0 \(a0a0a0a\)$/)
    })

    it('is «sviluppo» for a development build', () => {
      expect(versionLine(null)).toHaveTextContent(/^Versione sviluppo$/)
    })
  })
})
