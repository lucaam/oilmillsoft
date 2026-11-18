import { act, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RESYNC_EVENT } from '../../../lib/api'
import { bindReadCacheUser, getStaleSince, saveSnapshot } from '../../../offline/readCache'
import { useWeighingSettings } from '../useWeighingsData'

const answer = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })

function Probe() {
  const settings = useWeighingSettings()
  return <output data-test-subj="settings">{settings.loading ? 'loading' : `${settings.boxTareKg}/${settings.limitKg}`}</output>
}

describe('useWeighingSettings', () => {
  // offline-core I2: a snapshot read while the server was away kept the page "stale" (the sync
  // banner stayed after the reconnection) because nothing read the settings again
  it('reads the crate settings again after a resync, and the page is no longer stale', async () => {
    bindReadCacheUser(7)
    await saveSnapshot('settings', { box_tare_kg: '5.000', single_box_weight_limit_kg: '140.000' })
    let serverUp = false
    const fetchMock = vi.fn(async (url) => {
      if (!String(url).includes('/weighing-settings/')) return answer({})
      if (!serverUp) throw new TypeError('Failed to fetch') // the network is there, the API is not
      return answer({ box_tare_kg: '5.500', single_box_weight_limit_kg: '150.000' })
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<Probe />)
    // without the server: the snapshot, and the page says its data is not up to date
    await waitFor(() => expect(screen.getByTestId('settings')).toHaveTextContent('5.000/140.000'))
    expect(getStaleSince()).not.toBeNull()

    serverUp = true
    act(() => {
      window.dispatchEvent(new CustomEvent(RESYNC_EVENT, { detail: { source: 'connectivity' } }))
    })
    await waitFor(() => expect(screen.getByTestId('settings')).toHaveTextContent('5.500/150.000'))
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/weighing-settings/'))).toHaveLength(2)
    await waitFor(() => expect(getStaleSince()).toBeNull())
  })

  it('stops listening once unmounted', async () => {
    const fetchMock = vi.fn(async () => answer({ box_tare_kg: '5.500', single_box_weight_limit_kg: '150.000' }))
    vi.stubGlobal('fetch', fetchMock)
    const { unmount } = render(<Probe />)
    await waitFor(() => expect(screen.getByTestId('settings')).toHaveTextContent('5.500/150.000'))
    unmount()
    window.dispatchEvent(new CustomEvent(RESYNC_EVENT, { detail: { source: 'connectivity' } }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
