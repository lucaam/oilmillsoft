import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { renderUi } from '../../test/renderUi'
import Navigation from '../Navigation'

const as = (role) => ({ username: `e2e.${role}`, role })

describe('Navigation', () => {
  afterEach(() => window.localStorage.clear())

  it('groups the office pages by section and marks the current one', () => {
    renderUi(<Navigation currentPage="weighings" user={as('office')} />)
    const nav = screen.getByTestId('shell-nav')
    expect(within(nav).getByTestId('shell-nav-section-operations')).toHaveTextContent('Lavorazione')
    expect(within(nav).getByTestId('shell-nav-section-sales')).toHaveTextContent('Clienti e vendite')
    expect(within(nav).queryByTestId('shell-nav-item-users')).not.toBeInTheDocument()
    expect(screen.getByTestId('shell-nav-item-weighings')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByTestId('shell-nav-item-weighings')).toHaveAttribute('href', '/weighings')
  })

  it('keeps a collapsed section collapsed on this device, never the current page', () => {
    const { unmount } = renderUi(<Navigation currentPage="weighings" user={as('office')} />)
    fireEvent.click(screen.getByTestId('shell-nav-section-sales'))
    expect(screen.getByTestId('shell-nav-section-sales')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('shell-nav-section-operations')).toBeDisabled()
    unmount()

    renderUi(<Navigation currentPage="customers" user={as('office')} />)
    // the stored choice yields to the section of the page on screen
    expect(screen.getByTestId('shell-nav-section-sales')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('shell-nav-section-production')).toHaveAttribute('aria-expanded', 'true')
  })

  it('lists the few pages of the tablet without sections', () => {
    renderUi(<Navigation currentPage="queue" user={as('tablet')} />)
    expect(screen.queryByTestId('shell-nav-section-operations')).not.toBeInTheDocument()
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/queue', '/bookings', '/tablet_customers', '/public_queue', '/settings'])
  })
})
