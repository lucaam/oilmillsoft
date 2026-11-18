import { act, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import useBranding, { BRANDING_REFRESH_EVENT } from '../useBranding'

const answer = (data) => ({ ok: true, status: 200, headers: new Headers(), json: async () => data })

function Probe() {
  const branding = useBranding()
  return <output data-test-subj="branding">{`${branding.mill_name}|${branding.mill_logo_url}`}</output>
}

describe('useBranding', () => {
  it('keeps the latest read: the start read answering after the save never puts the old logo back', async () => {
    const pending = []
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => pending.push(resolve))))
    render(<Probe />)
    expect(screen.getByTestId('branding')).toHaveTextContent('OilMill|')
    await waitFor(() => expect(pending).toHaveLength(1)) // the start read, still on its way

    // the administrator saves a logo: AdminPage asks for a new read
    act(() => {
      window.dispatchEvent(new CustomEvent(BRANDING_REFRESH_EVENT))
    })
    await waitFor(() => expect(pending).toHaveLength(2))
    await act(async () => {
      pending[1](answer({ mill_name: 'Frantoio Rossi', mill_logo_url: '/media/branding/logo.png' }))
    })
    await waitFor(() => expect(screen.getByTestId('branding')).toHaveTextContent('Frantoio Rossi|/media/branding/logo.png'))

    // the start read answers last, with the settings before the save
    await act(async () => {
      pending[0](answer({ mill_name: 'OilMill', mill_logo_url: '' }))
    })
    expect(screen.getByTestId('branding')).toHaveTextContent('Frantoio Rossi|/media/branding/logo.png')
  })

  it('reads again on the refresh event, and not after the unmount', async () => {
    const fetchMock = vi.fn(async () => answer({ mill_name: 'Frantoio', mill_logo_url: '' }))
    vi.stubGlobal('fetch', fetchMock)
    const { unmount } = render(<Probe />)
    await waitFor(() => expect(screen.getByTestId('branding')).toHaveTextContent('Frantoio|'))
    act(() => {
      window.dispatchEvent(new CustomEvent(BRANDING_REFRESH_EVENT))
    })
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    unmount()
    window.dispatchEvent(new CustomEvent(BRANDING_REFRESH_EVENT))
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
