import { render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import { ConnectivityProvider, useConnectivity } from '../ConnectivityProvider'
import SyncBanner from '../SyncBanner'
import SyncIndicator from '../SyncIndicator'
import { afterLogout, beforeLogout } from '../logoutGuard'
import { loadSnapshot, saveSnapshot } from '../readCache'

// WP0 stubs (fase-2-ux-offline.md §5.3): the shell and the TV can use them before WP3 exists,
// with no effect at all.
function Probe() {
  return <output data-test-subj="connectivity">{JSON.stringify(useConnectivity())}</output>
}

const ONLINE = { status: 'online', online: true, pending: 0, conflicts: 0 }

describe('offline stubs', () => {
  it('report a device always online, with or without the provider', () => {
    const { unmount } = render(<ConnectivityProvider user={{ id: 1, role: 'tablet' }} refreshUser={vi.fn()}><Probe /></ConnectivityProvider>)
    expect(JSON.parse(screen.getByTestId('connectivity').textContent)).toEqual(ONLINE)
    unmount()
    render(<Probe />)
    expect(JSON.parse(screen.getByTestId('connectivity').textContent)).toEqual(ONLINE)
  })

  it('render no indicator and no banner', () => {
    const { container } = render(<EuiProvider colorMode="light"><SyncIndicator /><SyncBanner /></EuiProvider>)
    expect(container).toBeEmptyDOMElement()
  })

  it('never block a logout and clear nothing', async () => {
    await expect(beforeLogout({ user: { id: 1 } })).resolves.toBe(true)
    await expect(afterLogout({ user: { id: 1 } })).resolves.toBeUndefined()
  })

  it('store no snapshot and find none', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await expect(saveSnapshot('queue', { items: [1] })).resolves.toBeNull()
    await expect(loadSnapshot('queue')).resolves.toBeNull()
    expect(setItem).not.toHaveBeenCalled()
  })
})
