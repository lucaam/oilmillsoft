import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// the TV only uses the read cache's API
const readCache = vi.hoisted(() => ({ saveSnapshot: vi.fn(), loadSnapshot: vi.fn() }))
vi.mock('../../offline/readCache', () => readCache)

import PublicQueueViewPage from '../PublicQueueViewPage'
import { renderUi } from '../../test/renderUi'

const ticket = (id, status, extra = {}) => ({
  id,
  queue_number: id,
  position: id,
  status,
  customer: { full_name: null, masked: `Z*** Ü*** ${id}`, customer_number: `C000${id}` },
  olives_kg: 410.5,
  started_at: status === 'milling' ? new Date().toISOString() : null,
  oil_liters: 0,
  completed_at: status === 'completed' ? new Date().toISOString() : null,
  public_token: `token-${id}`,
  public_weighing_url: `http://tv/public/weighing?t=token-${id}`,
  public_qr_url: `/api/v1/public/links/token-${id}/qr/`,
  ...extra,
})

const payload = {
  queue: [ticket(1, 'milling'), ticket(2, 'completed'), ticket(3, 'queued')],
  insights: { kpis: { avg_milling_minutes: 50 }, queue_snapshot: { predicted_next_start_in_minutes: 12.6 }, predictions: [] },
  branding: { mill_name: 'Terravecchia', mill_logo_url: '' },
  public_queue: { carousel_enabled: true, max_cards_per_page: 8, carousel_seconds: 15 },
}

const ok = (body) => ({ ok: true, status: 200, json: async () => body })
const unavailable = () => ({ ok: false, status: 503, json: async () => null })
const setWidth = (width) => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
const initialWidth = window.innerWidth

const renderPage = () => renderUi(<PublicQueueViewPage />, { router: false })
const initialHeight = window.innerHeight

afterEach(() => {
  vi.useRealTimers()
  readCache.saveSnapshot.mockReset()
  readCache.loadSnapshot.mockReset()
  setWidth(initialWidth)
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: initialHeight })
})

describe('PublicQueueViewPage', () => {
  it('shows the queue and keeps a masked copy of the payload for a start without network', async () => {
    readCache.saveSnapshot.mockResolvedValue(null)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok(payload)))
    renderPage()
    expect(await screen.findAllByTestId('public-ticket-card')).toHaveLength(2) // milling and ready
    expect(screen.queryByTestId('public-stale')).not.toBeInTheDocument()
    expect(screen.getByText('13 min')).toBeInTheDocument() // next start, formatted (not toFixed)

    await waitFor(() => expect(readCache.saveSnapshot).toHaveBeenCalledTimes(1))
    const [name, copy] = readCache.saveSnapshot.mock.calls[0]
    expect(name).toBe('public:queue')
    expect(copy.queue[0]).toEqual({
      id: 1, queue_number: 1, position: 1, status: 'milling', account: null, olives_kg: 410.5, oil_liters: 0,
      started_at: payload.queue[0].started_at, completed_at: null, public_qr_url: '/api/v1/public/links/token-1/qr/',
      customer: { masked: 'Z*** Ü*** 1', customer_number: 'C0001' },
    })
    expect(JSON.stringify(copy)).not.toContain('full_name')
  })

  it('shows the expected end of a partita in milling, on its card and in the list of the millings', async () => {
    readCache.saveSnapshot.mockResolvedValue(null)
    const end = new Date(Date.now() + 25 * 60_000)
    const predictions = [{ ticket_id: 1, queue_number: 1, estimated_wait_minutes: 0, estimated_start_at: payload.queue[0].started_at, estimated_end_at: end.toISOString() }]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ ...payload, insights: { ...payload.insights, predictions } })))
    renderPage()
    const time = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }).format(end)
    expect(await screen.findByTestId('public-milling-end')).toHaveTextContent(`Fine prevista alle ${time}`)
    const [milling] = screen.getAllByTestId('public-ticket-card')
    expect(milling).toHaveTextContent(`Fine prevista${time}`)
  })

  it('says a milling past its expected end ends at any moment', async () => {
    readCache.saveSnapshot.mockResolvedValue(null)
    const end = new Date(Date.now() - 60_000)
    const predictions = [{ ticket_id: 1, queue_number: 1, estimated_wait_minutes: 0, estimated_start_at: payload.queue[0].started_at, estimated_end_at: end.toISOString() }]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ ...payload, insights: { ...payload.insights, predictions } })))
    renderPage()
    expect(await screen.findByTestId('public-milling-end')).toHaveTextContent('Fine prevista a momenti')
    const [milling] = screen.getAllByTestId('public-ticket-card')
    expect(milling).toHaveTextContent('Fine previstaA momenti')
  })

  // WH-P: an own partita (the mill's, no customer) is shown as such, never as a customer's masked name
  it('shows an own partita as "Conto proprio" without a customer code', async () => {
    readCache.saveSnapshot.mockResolvedValue(null)
    const own = ticket(4, 'milling', { account: 'own', customer: { full_name: null, masked: 'Cliente', customer_number: null } })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ ...payload, queue: [own] })))
    renderPage()
    const [card] = await screen.findAllByTestId('public-ticket-card')
    // the customer's row says the mill's own account, and there is no customer code
    expect(card).toHaveTextContent('ClienteConto proprio')
    expect(card).not.toHaveTextContent('Codice cliente')
    await waitFor(() => expect(readCache.saveSnapshot).toHaveBeenCalled())
    expect(readCache.saveSnapshot.mock.calls[0][1].queue[0]).toMatchObject({ account: 'own', customer: { customer_number: null } })
  })

  // the contract of H-fix: an own partita has `account`, no customer, no token and no QR; an older
  // payload may still carry the link of its first delivery, which the TV never shows for the mill
  it('shows no QR for an own partita, nor a placeholder waiting for one', async () => {
    readCache.saveSnapshot.mockResolvedValue(null)
    const own = ticket(4, 'milling', { account: 'own', customer: null, public_token: null, public_weighing_url: null, public_qr_url: null })
    const olderOwn = ticket(5, 'milling', { account: 'own', customer: { full_name: null, masked: 'Cliente', customer_number: null } })
    const theirs = ticket(6, 'milling', { account: 'third_party' })
    // the page shows two cards at a time in jsdom's window: one render per pair
    for (const [mill, customer] of [[own, theirs], [olderOwn, theirs]]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ ...payload, queue: [mill, customer] })))
      const { unmount } = renderPage()
      const cards = await screen.findAllByTestId('public-ticket-card')
      expect(cards).toHaveLength(2)
      const [millCard, customerCard] = [mill, customer].map((item) => cards.find((card) => card.textContent.includes(`#${item.queue_number}`)))
      expect(millCard).toHaveTextContent('Conto proprio')
      expect(within(millCard).queryByTestId('public-ticket-qr')).toBeNull()
      expect(within(millCard).queryByTestId('public-ticket-qr-pending')).toBeNull()
      expect(within(customerCard).getByTestId('public-ticket-qr')).toHaveAttribute('src', '/api/v1/public/links/token-6/qr/')
      expect(customerCard).toHaveTextContent('C0006')
      unmount()
    }
  })

  it('says the queue is unavailable when the first load fails and no copy exists, never "no tickets"', async () => {
    readCache.loadSnapshot.mockResolvedValue(null)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(unavailable()))
    renderPage()
    expect(await screen.findByTestId('public-error')).toHaveTextContent('Coda non disponibile')
    expect(screen.queryByText('Nessuna partita in molitura o pronta')).not.toBeInTheDocument()
    expect(screen.queryByTestId('public-ticket-list')).not.toBeInTheDocument()
    expect(readCache.loadSnapshot).toHaveBeenCalledWith('public:queue')
  })

  it('starts from the saved copy when the server does not answer, marked as old', async () => {
    const savedAt = Date.now() - 10 * 60 * 1000
    readCache.loadSnapshot.mockResolvedValue({ savedAt, data: payload })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    renderPage()
    expect(await screen.findAllByTestId('public-ticket-card')).toHaveLength(2)
    expect(await screen.findByTestId('public-stale')).toHaveTextContent('Dati non aggiornati da 10 min')
    expect(screen.queryByTestId('public-error')).not.toBeInTheDocument()
  })

  it('marks a copy from the cache as old even when it is only seconds old', async () => {
    readCache.loadSnapshot.mockResolvedValue({ savedAt: Date.now() - 5000, data: payload })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    renderPage()
    expect(await screen.findAllByTestId('public-ticket-card')).toHaveLength(2)
    expect(await screen.findByTestId('public-stale')).toHaveTextContent(/^Dati non aggiornati$/)
  })

  it('marks the data as old as soon as a refresh fails, with their age past a minute, and clears it after a good one', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    readCache.saveSnapshot.mockResolvedValue(null)
    const fetchMock = vi.fn().mockResolvedValue(ok(payload))
    vi.stubGlobal('fetch', fetchMock)
    renderPage()
    await act(async () => {}) // the first load
    expect(screen.getAllByTestId('public-ticket-card')).toHaveLength(2)
    expect(screen.queryByTestId('public-stale')).not.toBeInTheDocument()

    fetchMock.mockResolvedValue(unavailable())
    await act(async () => { vi.advanceTimersByTime(30_000) }) // a failed poll
    expect(screen.getByTestId('public-stale')).toHaveTextContent(/^Dati non aggiornati$/)
    await act(async () => { vi.advanceTimersByTime(31_000) }) // another one: 61 s old
    expect(screen.getByTestId('public-stale')).toHaveTextContent('Dati non aggiornati da 1 min')
    expect(screen.getAllByTestId('public-ticket-card')).toHaveLength(2) // the last data stay on screen

    fetchMock.mockResolvedValue(ok(payload))
    await act(async () => { vi.advanceTimersByTime(30_000) })
    await act(async () => {})
    expect(screen.queryByTestId('public-stale')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('marks the data as old when refreshes hang for two polls without failing', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    readCache.saveSnapshot.mockResolvedValue(null)
    const fetchMock = vi.fn().mockResolvedValue(ok(payload))
    vi.stubGlobal('fetch', fetchMock)
    renderPage()
    await act(async () => {})
    fetchMock.mockReturnValue(new Promise(() => {})) // never answers, never fails
    await act(async () => { vi.advanceTimersByTime(30_000) })
    expect(screen.queryByTestId('public-stale')).not.toBeInTheDocument()
    await act(async () => { vi.advanceTimersByTime(31_000) })
    expect(screen.getByTestId('public-stale')).toHaveTextContent('Dati non aggiornati da 1 min')
  })

  it('fits the TV screen, and scrolls as one page on a phone', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok(payload)))
    readCache.saveSnapshot.mockResolvedValue(null)
    setWidth(1920)
    const { unmount } = renderPage()
    await screen.findAllByTestId('public-ticket-card')
    expect(screen.getByTestId('public-kiosk')).toHaveAttribute('data-layout', 'kiosk')
    expect(window.getComputedStyle(screen.getByTestId('public-kiosk')).overflow).toBe('hidden')
    unmount()

    setWidth(390)
    renderPage()
    await screen.findAllByTestId('public-ticket-card')
    const kiosk = screen.getByTestId('public-kiosk')
    expect(kiosk).toHaveAttribute('data-layout', 'scroll')
    expect(window.getComputedStyle(kiosk).overflow).not.toBe('hidden')
    expect(window.getComputedStyle(screen.getByTestId('public-status-panel')).overflowY).not.toBe('auto')
    expect(within(screen.getByTestId('public-status-panel')).getAllByTestId('public-ready-item')).toHaveLength(1)
  })

  it('puts the state of the milling beside the cards on the TV and under them on a phone', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok(payload)))
    readCache.saveSnapshot.mockResolvedValue(null)
    setWidth(1920)
    const { unmount } = renderPage()
    await screen.findAllByTestId('public-ticket-card')
    const panel = () => screen.getByTestId('public-status-panel')
    const cards = () => screen.getByTestId('public-ticket-list').parentElement
    expect(panel().parentElement).toBe(cards().parentElement)
    expect(panel().parentElement.style.flexDirection).toBe('row')
    expect([cards().style.flex, panel().style.flex]).toEqual(['3 1 0%', '1 1 0%'])
    unmount()

    setWidth(412)
    renderPage()
    await screen.findAllByTestId('public-ticket-card')
    // one column: no flex basis of 0 that squeezes the panel beside the cards
    expect(panel().parentElement.style.flexDirection).toBe('column')
    expect([cards().style.flex, panel().style.flex]).toEqual(['', ''])
  })

  it('marks what is ready with the readable green of the scheme, not a shade that fades on the dark TV', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok(payload)))
    readCache.saveSnapshot.mockResolvedValue(null)
    renderPage()
    const ready = await screen.findAllByTestId('public-ready-item')
    expect(ready[0].querySelector('svg')).toHaveAttribute('fill', 'var(--mantine-color-green-light-color)')
  })

  it('names the mill, lists what is ready to pick up and refreshes on request', async () => {
    readCache.saveSnapshot.mockResolvedValue(null)
    const fetchMock = vi.fn().mockResolvedValue(ok(payload))
    vi.stubGlobal('fetch', fetchMock)
    renderPage()
    const ready = await screen.findAllByTestId('public-ready-item')
    expect(ready).toHaveLength(1)
    for (const text of ['#2', 'Z*** Ü*** 2', 'C0002', '410,5 kg']) expect(ready[0]).toHaveTextContent(text)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Terravecchia')
    expect(screen.getByTestId('public-clock')).toBeInTheDocument()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByTestId('public-refresh'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(String(fetchMock.mock.calls[1][0])).toContain('/public-queue/')
  })
})

// jsdom's window (1024×768) fits two cards a page: five in milling or ready make three pages
describe('PublicQueueViewPage carousel', () => {
  const spotlight = (count) => ({
    ...payload,
    queue: Array.from({ length: count }, (_, index) => ticket(index + 1, index < 2 ? 'milling' : 'completed')),
    // no page turns by itself during a test
    public_queue: { carousel_enabled: true, max_cards_per_page: 8, carousel_seconds: 600 },
  })
  const shownNumbers = () => screen.getAllByTestId('public-ticket-card').map((card) => card.textContent.match(/^#(\d+)/)[1])
  const pageText = () => screen.getByTestId('public-carousel-page').textContent
  // the cards on screen, and the effects of the render that showed them run
  const shown = async () => {
    await screen.findAllByTestId('public-ticket-card')
    await act(async () => {})
  }

  it('turns its pages with the arrows, keeps the page on a refresh with the same cards, and starts again from the first with another number of cards', async () => {
    readCache.saveSnapshot.mockResolvedValue(null)
    // every answer a new payload, as the network's
    let count = 5
    const fetchMock = vi.fn(async () => ok(spotlight(count)))
    vi.stubGlobal('fetch', fetchMock)
    renderPage()
    await shown()
    expect(pageText()).toMatch(/^Pagina 1\/3/)
    expect(shownNumbers()).toEqual(['1', '2'])

    fireEvent.click(screen.getByTestId('public-carousel-next'))
    expect(pageText()).toMatch(/^Pagina 2\/3/)
    expect(shownNumbers()).toEqual(['3', '4'])

    fireEvent.click(screen.getByTestId('public-refresh'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByTestId('public-refresh')).not.toHaveAttribute('data-loading'))
    expect(pageText()).toMatch(/^Pagina 2\/3/)
    expect(shownNumbers()).toEqual(['3', '4'])

    // six cards: still three pages, but the carousel starts again from the first
    count = 6
    fireEvent.click(screen.getByTestId('public-refresh'))
    await waitFor(() => expect(pageText()).toMatch(/^Pagina 1\/3/))
    expect(shownNumbers()).toEqual(['1', '2'])
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  // the theme gives the variable 3:1 on the track and on the cards in both schemes (theme.test.js)
  it('fills the progress of the rotation with the secondary progress colour of the scheme', async () => {
    readCache.saveSnapshot.mockResolvedValue(null)
    vi.stubGlobal('fetch', vi.fn(async () => ok(spotlight(5))))
    renderPage()
    await shown()
    const progress = screen.getByRole('progressbar', { name: 'Avanzamento della rotazione' })
    expect(progress.style.getPropertyValue('--progress-section-color')).toBe('var(--app-progress-secondary)')
  })

  it('starts again from the first page when the screen fits another number of cards', async () => {
    readCache.saveSnapshot.mockResolvedValue(null)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok(spotlight(5))))
    renderPage()
    await shown()
    fireEvent.click(screen.getByTestId('public-carousel-next'))
    expect(pageText()).toMatch(/^Pagina 2\/3/)

    // a taller screen: three cards a page, two pages
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 1100 })
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(pageText()).toMatch(/^Pagina 1\/2/)
    expect(shownNumbers()).toEqual(['1', '2', '3'])
  })
})
