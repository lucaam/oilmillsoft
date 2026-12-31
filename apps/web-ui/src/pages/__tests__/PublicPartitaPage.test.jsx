import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../test/renderUi'
import PublicPartitaPage from '../PublicPartitaPage'

const reply = (status, body) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const PARTITA = {
  branding: { mill_name: 'Frantoio di prova', mill_logo_url: '' },
  partita: {
    queue_number: 12, campaign: '2026/27', status: 'queued', olives_kg: '410.00',
    eta: { estimated_wait_minutes: 35, estimated_start_at: '2026-12-29T10:35:00+01:00', estimated_end_at: '2026-12-29T11:25:00+01:00' },
  },
  customer: { customer_number: 'C0003', masked: 'Giu*** D***' },
}

function open(token = 'abc:signed') {
  window.history.pushState({}, '', token ? `/public/partita?t=${encodeURIComponent(token)}` : '/public/partita')
  return renderUi(<PublicPartitaPage />, { router: false })
}

describe('PublicPartitaPage', () => {
  afterEach(() => window.history.pushState({}, '', '/'))

  it('shows the partita as the TV does: number, state, kilos, times, the masked customer', async () => {
    const fetchMock = vi.fn(async () => reply(200, PARTITA))
    vi.stubGlobal('fetch', fetchMock)
    open()
    expect(await screen.findByTestId('public-partita-number')).toHaveTextContent('#12')
    expect(screen.getByTestId('public-partita-status')).toHaveTextContent('In coda')
    expect(screen.getByTestId('public-partita')).toHaveTextContent('C0003 · Giu*** D***')
    expect(screen.getByTestId('public-partita')).toHaveTextContent('410')
    expect(screen.getByTestId('public-partita-wait')).toHaveTextContent('Attesa stimata')
    expect(screen.getByTestId('public-partita-wait-value')).toHaveTextContent('35 min')
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/v1/public/partite/abc%3Asigned/')
    // the TV's link never opens a receipt or asks for its PIN
    expect(screen.queryByText(/PIN|ricevuta/i)).not.toBeInTheDocument()
  })

  it('says the partita left the queue on 410', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(410, { detail: 'Link scaduto o revocato.', code: 'link_gone' })))
    open()
    expect(await screen.findByTestId('public-partita-gone')).toHaveTextContent('non è più in coda')
  })

  it('says the link is not valid on 404 and without a token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(404, { detail: 'Link non trovato.', code: 'not_found' })))
    const { unmount } = open()
    expect(await screen.findByTestId('public-partita-missing')).toHaveTextContent('Link non valido')
    unmount()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    open(null)
    expect(screen.getByTestId('public-partita-missing')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('in milling shows only the expected end, no wait nor a start already past', async () => {
    const milling = { ...PARTITA, partita: { ...PARTITA.partita, status: 'milling' } }
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, milling)))
    open()
    expect(await screen.findByTestId('public-partita-status')).toHaveTextContent('In molitura')
    expect(screen.getByTestId('public-partita-end')).toBeInTheDocument()
    expect(screen.queryByTestId('public-partita-start')).not.toBeInTheDocument()
    expect(screen.queryByTestId('public-partita-wait')).not.toBeInTheDocument()
  })

  it('a refresh that fails keeps the partita and says the data are old, until one succeeds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(reply(200, PARTITA))
        .mockResolvedValueOnce(reply(503, { detail: 'Servizio non disponibile.' }))
        .mockResolvedValue(reply(200, PARTITA))
      vi.stubGlobal('fetch', fetchMock)
      open()
      expect(await screen.findByTestId('public-partita-number')).toHaveTextContent('#12')
      expect(screen.queryByTestId('public-partita-stale')).not.toBeInTheDocument()
      await act(() => vi.advanceTimersByTimeAsync(30_000))
      expect(await screen.findByTestId('public-partita-stale')).toHaveTextContent('Dati non aggiornati')
      expect(screen.getByTestId('public-partita-number')).toHaveTextContent('#12')
      await act(() => vi.advanceTimersByTimeAsync(30_000))
      expect(screen.queryByTestId('public-partita-stale')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('offers a retry when the server cannot answer', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(reply(503, { detail: 'Servizio non disponibile.' }))
      .mockResolvedValueOnce(reply(200, PARTITA))
    vi.stubGlobal('fetch', fetchMock)
    open()
    fireEvent.click(await screen.findByTestId('public-partita-error-retry'))
    expect(await screen.findByTestId('public-partita-number')).toHaveTextContent('#12')
  })
})
