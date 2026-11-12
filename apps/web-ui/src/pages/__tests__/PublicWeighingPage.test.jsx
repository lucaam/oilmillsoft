import { render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PublicWeighingPage from '../PublicWeighingPage'

const link = {
  branding: { mill_name: 'Frantoio Test', mill_logo_url: '' },
  weighing: {
    id: 7,
    is_validated: true,
    queue_status: 'queued',
    queue_number: 12,
    net_kg: '492.125',
    tare_kg: '7.875',
    customer_masked: 'Ma*** Ro***',
    customer_number: 'C0007',
    occurred_at: '2026-11-12T08:05:00Z',
    source: 'scale_device',
  },
  prediction: null,
}

function renderPage(search = '?t=token-abc') {
  window.history.replaceState(null, '', `/public/weighing${search}`)
  return render(<EuiProvider colorMode="light"><PublicWeighingPage /></EuiProvider>)
}

afterEach(() => {
  window.history.replaceState(null, '', '/')
})

describe('PublicWeighingPage', () => {
  it('shows the weights to the gram, as stored, in the mill time zone', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => link })
    vi.stubGlobal('fetch', fetchMock)
    renderPage()

    expect(await screen.findByText('492,125 kg')).toBeInTheDocument()
    expect(screen.getByText('7,875 kg')).toBeInTheDocument()
    expect(screen.getByText('Ma*** Ro***')).toBeInTheDocument()
    expect(screen.getByText('Bilancia')).toBeInTheDocument()
    expect(screen.getByText('12/11/26, 09:05')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/public/links/token-abc/')
  })

  it("explains an expired link with the backend's message and a proxy error with its own", async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 410, json: async () => ({ detail: 'Link scaduto.' }) }))
    const { unmount } = renderPage()
    expect(await screen.findByText('Link scaduto.')).toBeInTheDocument()
    unmount()

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502, json: async () => { throw new SyntaxError('not JSON') } }))
    renderPage()
    expect(await screen.findByText('Impossibile caricare la pesata. (HTTP 502)')).toBeInTheDocument()
  })

  it('needs the token of the QR code', async () => {
    vi.stubGlobal('fetch', vi.fn())
    renderPage('')
    expect(await screen.findByText('Link non valido: manca il codice del QR.')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })
})
