import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../test/renderUi'
import i18n from '../../i18n'
import PublicWeighingPage from '../PublicWeighingPage'

const link = {
  branding: { mill_name: 'Frantoio Test', mill_logo_url: '' },
  // the public payload of views.profile_public.public_link_detail: no id of the weighing
  weighing: {
    is_validated: true,
    queue_status: 'queued',
    queue_number: 12,
    net_kg: '492.125',
    tare_kg: '7.875',
    customer_masked: 'Ma*** Ro***',
    customer_number: 'C0007',
    occurred_at: '2026-11-12T08:05:00Z',
  },
  prediction: null,
}

function renderPage(search = '?t=token-abc') {
  window.history.replaceState(null, '', `/public/weighing${search}`)
  return renderUi(<PublicWeighingPage />, { router: false })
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
    // the public payload has no source: the page names none
    expect(screen.queryByText('Fonte')).toBeNull()
    expect(screen.getByText('12/11/26, 09:05')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/public/links/token-abc/')
  })

  it('names the weighing by nothing the public payload lacks: no lone «#»', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => link }))
    renderPage()
    expect(await screen.findByText('492,125 kg')).toBeInTheDocument()
    expect(screen.queryByText('#')).toBeNull()
    expect(screen.queryByText('Pesata')).toBeNull()
    // the partita's number, which the payload has, stays
    expect(screen.getByText('#12')).toBeInTheDocument()
  })

  it('shows a partita in milling since its real start, with the expected end, never as a start to come', async () => {
    const milling = { ...link, weighing: { ...link.weighing, queue_status: 'milling' },
      prediction: { ticket_id: 3, queue_number: 12, estimated_wait_minutes: 0, estimated_start_at: '2026-11-12T08:00:00Z', estimated_end_at: '2099-11-12T08:50:00Z' } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => milling }))
    const { unmount } = renderPage()
    expect(await screen.findByText('dalle 09:00')).toBeInTheDocument()
    expect(screen.getByText('Fine prevista')).toBeInTheDocument()
    expect(screen.getByText('12/11/99, 09:50')).toBeInTheDocument()
    expect(screen.queryByText('Inizio stimato')).not.toBeInTheDocument()
    unmount()
    // an end already past while the page stays open: "a momenti", never a time gone by
    const late = { ...milling, prediction: { ...milling.prediction, estimated_end_at: '2026-11-12T08:50:00Z' } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => late }))
    renderPage()
    expect(await screen.findByText('A momenti')).toBeInTheDocument()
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

  it('tells an expired or revoked link (410 link_gone) in the language of the page', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 410, json: async () => ({ detail: 'Link scaduto o revocato.', code: 'link_gone' }) }))
    try {
      await i18n.changeLanguage('en')
      renderPage()
      expect(await screen.findByText('Link expired or revoked: ask the office for a new receipt.')).toBeInTheDocument()
    } finally {
      await i18n.changeLanguage('it')
    }
  })

  it('offers the PIN of the receipt under the masked page, and opens the portal with it', async () => {
    const portal = {
      branding: link.branding,
      partita: { queue_number: 12, campaign: '2026/27', status: 'milling', olives_kg: '492.13', eta: null },
      customer: { customer_number: 'C0007', masked: 'Ma*** Ro***' },
      receipt: { number: 3, campaign: '2026/27' },
      weighings: [],
      oil: null,
      charges: null,
      delivery: null,
    }
    const answers = {
      '/api/v1/public/links/token-abc/': link,
      '/api/v1/public/links/token-abc/pin/': { portal_key: 'k-1', expires_in: 1800 },
      '/api/v1/public/links/token-abc/portal/': portal,
    }
    const fetchMock = vi.fn(async (url) => ({ ok: true, status: 200, headers: new Headers(), json: async () => answers[url] }))
    vi.stubGlobal('fetch', fetchMock)
    window.sessionStorage.clear()
    renderPage()

    const pin = await screen.findByTestId('portal-pin')
    expect(fetchMock).toHaveBeenCalledTimes(1) // no portal request without a key
    fireEvent.change(pin, { target: { value: '654321' } })
    fireEvent.click(screen.getByTestId('portal-unlock'))

    // «Area cliente» while the portal loads, then the partita
    await waitFor(() => expect(screen.getByTestId('portal-title')).toHaveTextContent('Partita n. 12 – campagna 2026/27'))
    expect(screen.getByTestId('portal-step-milling')).toHaveAttribute('data-step-status', 'current')
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/public/links/token-abc/',
      '/api/v1/public/links/token-abc/pin/',
      '/api/v1/public/links/token-abc/portal/',
    ])
    window.sessionStorage.clear()
  })

  it('names the net and the tare as this weighing\'s, the partita being the portal\'s', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => link }))
    renderPage()
    expect(await screen.findByText('492,125 kg')).toBeInTheDocument()
    expect(screen.getByText('Netto di questa pesata')).toBeInTheDocument()
    expect(screen.getByText('Tara di questa pesata')).toBeInTheDocument()
    expect(screen.queryByText(/^Netto$/)).toBeNull()
  })

  it('offers a retry after a read failed on the way, and shows the weighing once it passes', async () => {
    let down = true
    const fetchMock = vi.fn(async () => (down ? Promise.reject(new TypeError('Failed to fetch'))
      : { ok: true, status: 200, json: async () => link }))
    vi.stubGlobal('fetch', fetchMock)
    renderPage()
    const failure = await screen.findByTestId('public-weighing-error')
    down = false
    fireEvent.click(within(failure).getByTestId('public-weighing-error-retry'))
    expect(await screen.findByText('492,125 kg')).toBeInTheDocument()
    expect(screen.queryByTestId('public-weighing-error')).toBeNull()
  })

  it('keeps the last word of an expired, revoked or unknown link: no retry', async () => {
    for (const [status, body] of [[410, { detail: 'Link scaduto o revocato.', code: 'link_gone' }], [404, { detail: 'Link non trovato.', code: 'not_found' }]]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status, json: async () => body }))
      const { unmount } = renderPage()
      expect(await screen.findByTestId('public-weighing-error')).toBeInTheDocument()
      expect(screen.queryByTestId('public-weighing-error-retry')).toBeNull()
      unmount()
    }
    vi.stubGlobal('fetch', vi.fn())
    renderPage('')
    expect(await screen.findByTestId('public-weighing-error')).toHaveTextContent('Link non valido: manca il codice del QR.')
    expect(screen.queryByTestId('public-weighing-error-retry')).toBeNull()
  })

  it('needs the token of the QR code', async () => {
    vi.stubGlobal('fetch', vi.fn())
    renderPage('')
    expect(await screen.findByText('Link non valido: manca il codice del QR.')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })
})
