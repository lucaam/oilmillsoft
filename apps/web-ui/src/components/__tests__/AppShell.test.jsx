import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import undoStore from '../../lib/undoStore'
import { TOUCH_MODE_STORAGE_KEY, writeTouchMode } from '../../hooks/useLayoutMode'

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

import AppShell from '../AppShell'

const setWidth = (width) => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
const initialWidth = window.innerWidth

function renderShell(user, { page = 'queue' } = {}) {
  return render(
    <EuiProvider colorMode="light">
      <MemoryRouter initialEntries={[`/${page}`]}>
        <Routes>
          <Route
            element={(
              <AppShell
                branding={{ mill_name: 'Frantoio', mill_logo_url: '' }}
                currentPage={page}
                user={user}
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
    </EuiProvider>,
  )
}

const TABLET = { username: 'e2e.tablet', role: 'tablet' }
const OFFICE = { username: 'e2e.office', role: 'office' }

afterEach(() => {
  window.localStorage.clear()
  setWidth(initialWidth)
  act(() => undoStore.clearLastAction())
})

describe('AppShell', () => {
  it('has the single undo in the header, neither in the sidebar nor in the user menu', () => {
    setWidth(1440)
    act(() => undoStore.setLastAction({ type: 'customer_create', page: 'customers', description: 'Elimina il cliente C0099', undo: { endpoint: '/customers/99/', method: 'DELETE' } }))
    renderShell(OFFICE)
    expect(screen.getAllByTestId('undo-button')).toHaveLength(1)
    expect(screen.getByTestId('undo-button')).toHaveTextContent('Annulla: Elimina il cliente C0099')
    expect(within(screen.getByTestId('app-sidebar')).queryByTestId('undo-button')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('shell-user-menu'))
    expect(screen.getByTestId('shell-logout')).toBeInTheDocument()
    expect(screen.getAllByTestId('undo-button')).toHaveLength(1)
  })

  it('keeps the undo in the header on compact screens, next to the menu button', () => {
    setWidth(430)
    act(() => undoStore.setLastAction({ type: 'x', page: 'queue', description: 'Riporta la partita #3 a «In coda»', undo: { endpoint: '/queue-tickets/undo/' } }))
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
    // the entries are 48 px links in touch mode
    const link = within(screen.getByTestId('app-sidebar')).getByTestId('shell-nav-item-queue')
    expect(link.tagName).toBe('A')
    expect(link).toHaveAttribute('aria-current', 'page')
    expect(window.getComputedStyle(link).minHeight).toBe('48px')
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
    expect(within(screen.getByTestId('app-sidebar')).getByRole('navigation')).toHaveClass('euiSideNav')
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
    expect(window.getComputedStyle(screen.getByTestId('shell-notifications')).minHeight).toBe('48px')
  })
})
