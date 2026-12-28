import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import undoStore from '../../lib/undoStore'
import { writeTouchMode } from '../../hooks/useLayoutMode'

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

import FullscreenLayout from '../FullscreenLayout'

const setWidth = (width) => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
const initialWidth = window.innerWidth

// The fullscreen views (tablet, forklift, TV): the page's title in the header, the undo, back,
// home, a key pad with the role's other pages, and the logout.
function renderAt(path, user, onLogout = vi.fn()) {
  render(
    <EuiProvider colorMode="light">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<FullscreenLayout branding={{ mill_name: 'Frantoio', mill_logo_url: '' }} landingPath="/tablet_customers" user={user} onLogout={onLogout} />}>
            <Route path="/tablet_customers" element={<p>vista tablet</p>} />
            <Route path="/weighings" element={<p>pesate</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </EuiProvider>,
  )
  return onLogout
}

afterEach(() => {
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

  it('logs out from the header', () => {
    setWidth(1280)
    const onLogout = renderAt('/tablet_customers', { role: 'tablet' })
    fireEvent.click(screen.getByTestId('fullscreen-logout'))
    expect(onLogout).toHaveBeenCalledTimes(1)
  })

  it('has the undo of the last action in the header, without opening the menu', () => {
    setWidth(1280)
    act(() => undoStore.setLastAction({ type: 'status_change', page: 'queue', description: 'Riporta la partita #3 a «In coda»', undo: { endpoint: '/queue-tickets/undo/', body: { event_id: 7 } } }))
    renderAt('/tablet_customers', { role: 'tablet' })
    expect(screen.getByTestId('undo-button')).toBeEnabled()
    expect(screen.getByTestId('undo-button')).toHaveTextContent('Annulla: Riporta la partita #3 a «In coda»')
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

  it('in touch mode gives the header buttons the touch size of the theme (50 px; measured by the E2E)', () => {
    setWidth(1280)
    act(() => writeTouchMode('on'))
    renderAt('/tablet_customers', { role: 'forklift' })
    for (const subj of ['fullscreen-back', 'fullscreen-home', 'fullscreen-nav-menu', 'fullscreen-logout', 'undo-button']) {
      expect(screen.getByTestId(subj).style.getPropertyValue('--button-height'), subj).toBe('var(--button-height-lg)')
    }
  })
})
