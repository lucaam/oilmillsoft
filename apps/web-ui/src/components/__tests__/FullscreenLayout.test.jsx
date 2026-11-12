import { fireEvent, render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import FullscreenLayout from '../FullscreenLayout'

// The fullscreen views (tablet, forklift, TV) moved out of main.jsx unchanged: the page's
// title in the header, back, home, the menu of the role's other pages, and the logout.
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

describe('FullscreenLayout', () => {
  it("shows the page and the role's other pages, never the current one", () => {
    renderAt('/tablet_customers', { role: 'forklift' })
    expect(screen.getByText('vista tablet')).toBeInTheDocument()
    expect(screen.getByText('Vista Tablet')).toBeInTheDocument() // nav.tablet_customers in the header

    fireEvent.click(screen.getByTestId('fullscreen-nav-menu'))
    expect(screen.getByTestId('fullscreen-nav-weighings')).toBeInTheDocument()
    expect(screen.queryByTestId('fullscreen-nav-tablet_customers')).not.toBeInTheDocument()
    expect(screen.queryByTestId('fullscreen-nav-queue')).not.toBeInTheDocument() // not the forklift's
    expect(screen.queryByTestId('fullscreen-nav-price_list')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('fullscreen-nav-weighings'))
    expect(screen.getByText('pesate')).toBeInTheDocument()
  })

  it('logs out from the header', () => {
    const onLogout = renderAt('/tablet_customers', { role: 'tablet' })
    fireEvent.click(screen.getByTestId('fullscreen-logout'))
    expect(onLogout).toHaveBeenCalledTimes(1)
  })
})
