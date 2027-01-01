import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import UiProvider from '../../ui/UiProvider'
import SyncIndicator from '../SyncIndicator'

const connectivity = { current: null }
vi.mock('../../hooks/useLayoutMode', () => ({ default: () => ({ layout: 'phone', touch: true, cards: true, lanes: 'tabs' }) }))
vi.mock('../ConnectivityProvider', () => ({ useConnectivity: () => connectivity.current }))

const state = (status) => ({ status, online: status === 'online', pending: 0, conflicts: 0, failed: 0, otherUsers: 0, realtime: 'live',
  sessionUnverified: false, lastSuccessAt: null })

describe('the connection state on a phone', () => {
  it('draws a different icon for each state, not only a coloured dot (WCAG 1.4.1)', () => {
    const icons = {}
    for (const status of ['online', 'offline', 'unreachable']) {
      connectivity.current = state(status)
      const { unmount } = render(<UiProvider env="test"><SyncIndicator /></UiProvider>)
      icons[status] = screen.getByTestId('sync-indicator-icon').innerHTML
      expect(screen.getByTestId('sync-indicator')).toHaveAttribute('aria-label', expect.stringMatching(/./))
      unmount()
    }
    expect(new Set(Object.values(icons)).size).toBe(3)
  })

  it('is a target of a control\'s height (48 px in touch mode), its icon in the scheme\'s colour of the state', () => {
    connectivity.current = state('offline')
    render(<UiProvider env="test"><SyncIndicator /></UiProvider>)
    const indicator = screen.getByTestId('sync-indicator')
    expect(indicator.style.minHeight).toBe('var(--app-control-height)')
    expect(indicator.style.minWidth).toBe('var(--app-control-height)')
    expect(screen.getByTestId('sync-indicator-icon').style.color).toBe('var(--app-text-warning)')
  })
})
