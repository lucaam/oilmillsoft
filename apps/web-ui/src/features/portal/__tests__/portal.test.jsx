import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderUi } from '../../../test/renderUi'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../../i18n'
import { ApiError } from '../../../lib/api'

const openPdf = vi.fn()
vi.mock('../../../lib/print', () => ({ openPdf: (...args) => openPdf(...args) }))

import CustomerPortal from '../CustomerPortal'
import { stepStatuses } from '../PortalDetails'
import { unlockErrorMessage } from '../usePortal'
import {
  PORTAL_REFRESH_MS,
  clearPortalKey,
  isLive,
  normalizePin,
  portalStorageKey,
  readPortalKey,
  writePortalKey,
} from '../portalSession'

const TOKEN = 'tok-abc'
const KEY = 'signed.portal.key'

const delivered = {
  branding: { mill_name: 'Frantoio Test', mill_logo_url: '' },
  partita: { queue_number: 12, campaign: '2026/27', status: 'collected', olives_kg: '250.00', eta: null },
  customer: { customer_number: 'F2PORT01', masked: 'G*** Q***' },
  receipt: { number: 7, campaign: '2026/27' },
  weighings: [{
    occurred_at: '2026-11-12T09:05:00+01:00', gross_kg: '261.000', tare_kg: '11.000', box_count: 11, net_kg: '250.000',
    is_validated: true, cultivar: 'Coratina', is_organic: true, certification: 'dop', certification_name: 'Terra di Bari',
    harvest_date: '2026-11-11',
  }],
  oil: { oil_kg: '37.79', oil_liters: '41.25', yield_percent: '15.12', completed_at: '2026-11-12T15:00:00+01:00' },
  charges: {
    // gross amounts, the list's prices without VAT here (4 % on the milling, 22 % on the tins)
    lines: [
      { description: 'Molitura', unit: 'kg', quantity: '250.000', unit_price: '0.2000', amount: '50.00', settled_in_oil: true, vat_rate: '4.00', amount_gross: '52.00' },
      { description: 'Latta da 5 L', unit: 'piece', quantity: '3.000', unit_price: '4.0000', amount: '12.00', settled_in_oil: false, vat_rate: '22.00', amount_gross: '14.64' },
    ],
    total: '66.64',
    vat_amount: '4.64',
    vat_included: true,
    prices_include_vat: false,
    closed: true,
  },
  delivery: {
    delivered_at: '2026-11-13T10:00:00+01:00', molenda_kg: '3.78', oil_returned_kg: '10.00', amount_due_cash: '14.64',
    vat_included: true, destination: 'deposit', oil_kept_in_stock_kg: '24.01',
  },
}

const queued = {
  ...delivered,
  partita: { ...delivered.partita, status: 'queued', eta: { estimated_wait_minutes: 40, estimated_start_at: '2026-11-12T11:00:00+01:00', estimated_end_at: null } },
  oil: null,
  charges: null,
  delivery: null,
}

const json = (status, body) => ({
  ok: status < 400,
  status,
  headers: new Headers({ 'Content-Type': 'application/json' }),
  json: async () => body,
})

function renderPortal() {
  return renderUi(<CustomerPortal token={TOKEN} />, { router: false })
}

const headerOf = (call, name) => new Headers(call[1]?.headers).get(name)
// the receipt's button once the partita is read: it is disabled until then
async function receiptButton() {
  const button = await screen.findByTestId('portal-receipt')
  await waitFor(() => expect(button).toBeEnabled())
  return button
}

beforeEach(() => {
  window.sessionStorage.clear()
  window.localStorage.clear()
})

afterEach(() => {
  openPdf.mockReset()
  vi.useRealTimers()
})

describe('portal helpers', () => {
  it('keep the key per token in sessionStorage only', () => {
    expect(readPortalKey(TOKEN)).toBeNull()
    writePortalKey(TOKEN, KEY)
    expect(window.sessionStorage.getItem(portalStorageKey(TOKEN))).toBe(KEY)
    expect(portalStorageKey(TOKEN)).toBe('oilmill-portal:tok-abc')
    expect(readPortalKey('other')).toBeNull()
    expect(window.localStorage.length).toBe(0)
    clearPortalKey(TOKEN)
    expect(readPortalKey(TOKEN)).toBeNull()
  })

  it('keep 6 digits of what is typed or pasted', () => {
    expect(normalizePin(' 12 34-567 ')).toBe('123456')
    expect(normalizePin('abc')).toBe('')
    expect(normalizePin(null)).toBe('')
  })

  it('refresh only while the partita waits or mills', () => {
    expect(isLive(queued)).toBe(true)
    expect(isLive({ partita: { status: 'milling' } })).toBe(true)
    expect(isLive(delivered)).toBe(false)
    expect(isLive({ partita: null })).toBe(false)
  })

  it('mark the steps of the partita', () => {
    expect(stepStatuses(undefined)).toEqual(['complete', 'incomplete', 'incomplete', 'incomplete', 'incomplete'])
    expect(stepStatuses('queued')).toEqual(['complete', 'current', 'incomplete', 'incomplete', 'incomplete'])
    expect(stepStatuses('milling')).toEqual(['complete', 'complete', 'current', 'incomplete', 'incomplete'])
    expect(stepStatuses('completed')).toEqual(['complete', 'complete', 'complete', 'current', 'incomplete'])
    expect(stepStatuses('collected')).toEqual(['complete', 'complete', 'complete', 'complete', 'complete'])
  })

  it('explain a refused PIN with the attempts left, the lockout or the reason', () => {
    const t = i18n.t.bind(i18n)
    const refusal = (code, data = {}) => ({ code, data: { code, ...data } })
    expect(unlockErrorMessage(t, refusal('pin_invalid', { attempts_left: 4 }), 'x')).toBe('PIN non corretto. Ancora 4 tentativi prima del blocco.')
    expect(unlockErrorMessage(t, refusal('pin_invalid', { attempts_left: 1 }), 'x')).toBe('PIN non corretto. Ancora 1 tentativo prima del blocco.')
    expect(unlockErrorMessage(t, refusal('pin_invalid', { attempts_left: 0 }), 'x')).toMatch(/bloccato per un'ora/)
    expect(unlockErrorMessage(t, refusal('pin_locked', { retry_after: 3540 }), 'x')).toBe('Troppi tentativi: riprova tra 59 minuti.')
    expect(unlockErrorMessage(t, refusal('pin_locked', { disabled: true }), 'x')).toMatch(/rivolgiti all'ufficio/)
    expect(unlockErrorMessage(t, refusal('no_pin'), 'x')).toMatch(/chiedi la ricevuta/)
    expect(unlockErrorMessage(t, refusal('throttled'), 'x')).toMatch(/Troppe richieste/)
    // the wait the server asks for, from Retry-After
    const throttled = new ApiError('Troppe richieste: riprova tra 30 secondi.', 429, { detail: 'Troppe richieste: riprova tra 30 secondi.', code: 'throttled' },
      new Headers({ 'Retry-After': '30' }))
    expect(unlockErrorMessage(t, throttled, 'x')).toBe('Troppe richieste: riprova tra 30 secondi.')
  })
})

describe('CustomerPortal', () => {
  it('opens with the right PIN and shows state, oil, weighings, charges and the deposit', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(200, { portal_key: KEY, expires_in: 1800 }))
      .mockResolvedValueOnce(json(200, delivered))
    vi.stubGlobal('fetch', fetchMock)
    renderPortal()

    const unlock = screen.getByTestId('portal-unlock')
    expect(unlock).toBeDisabled()
    fireEvent.change(screen.getByTestId('portal-pin'), { target: { value: '12a3456789' } })
    expect(screen.getByTestId('portal-pin')).toHaveValue('123456')
    expect(screen.getByTestId('portal-pin')).toHaveAttribute('inputmode', 'numeric')
    fireEvent.click(unlock)

    expect(await screen.findByTestId('portal-view')).toBeInTheDocument()
    await screen.findByTestId('portal-steps')
    const [pinCall, portalCall] = fetchMock.mock.calls
    expect(pinCall[0]).toBe('/api/v1/public/links/tok-abc/pin/')
    expect(pinCall[1].method).toBe('POST')
    expect(JSON.parse(pinCall[1].body)).toEqual({ pin: '123456' })
    expect(portalCall[0]).toBe('/api/v1/public/links/tok-abc/portal/')
    expect(headerOf(portalCall, 'X-Portal-Key')).toBe(KEY)
    expect(window.sessionStorage.getItem('oilmill-portal:tok-abc')).toBe(KEY)

    expect(screen.getByTestId('portal-title')).toHaveTextContent('Partita n. 12 – campagna 2026/27')
    expect(screen.getByTestId('portal-customer')).toHaveTextContent('F2PORT01 – G*** Q***')
    expect(screen.getByTestId('portal-step-collected')).toHaveAttribute('data-step-status', 'complete')
    expect(screen.getByTestId('portal-oil-kg')).toHaveTextContent('37,79 kg')
    expect(screen.getByTestId('portal-oil-liters')).toHaveTextContent('41,25 L')
    expect(screen.getByTestId('portal-oil-yield')).toHaveTextContent('15,12%')
    const row = screen.getAllByTestId('portal-weighing-row')
    expect(row).toHaveLength(1)
    expect(within(row[0]).getByText('250 kg')).toBeInTheDocument()
    expect(within(row[0]).getByText('261 kg')).toBeInTheDocument()
    expect(within(row[0]).getByText('DOP Terra di Bari')).toBeInTheDocument()
    expect(within(row[0]).getByText('BIO')).toBeInTheDocument()
    expect(screen.getByTestId('portal-charges-total')).toHaveTextContent('Totale IVA inclusa 66,64')
    expect(screen.getByTestId('portal-vat-note')).toHaveTextContent('di cui IVA 4,64')
    expect(screen.getByTestId('portal-vat-note')).toHaveTextContent('prezzi unitari del listino sono IVA esclusa')
    expect(screen.getByText('Prezzo unitario (IVA esclusa)')).toBeInTheDocument()
    expect(within(screen.getByTestId('portal-charges-table')).getByText('14,64 €', { exact: false })).toBeInTheDocument()
    expect(screen.getByTestId('portal-delivery')).toHaveTextContent('Importo in denaro (IVA inclusa)')
    expect(screen.getByTestId('portal-charges-state')).toHaveTextContent('Definitivi')
    expect(screen.getByText('pagato in olio')).toBeInTheDocument()
    expect(screen.getByText('3 pz')).toBeInTheDocument()
    expect(screen.getByTestId('portal-destination')).toHaveTextContent('In deposito')
    expect(screen.getByTestId('portal-kept-kg')).toHaveTextContent('24,01 kg')
    expect(screen.getByTestId('portal-delivery')).toHaveTextContent('3,78 kg')
    expect(screen.getByTestId('portal-delivery')).toHaveTextContent('10 kg')
  })

  it('shows the attempts left after a wrong PIN, keeps no key, and lets the customer try again', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(403, { detail: 'PIN non corretto.', code: 'pin_invalid', attempts_left: 3 }))
      .mockResolvedValueOnce(json(200, { portal_key: KEY, expires_in: 1800 }))
      .mockResolvedValueOnce(json(200, queued))
    vi.stubGlobal('fetch', fetchMock)
    renderPortal()
    fireEvent.change(screen.getByTestId('portal-pin'), { target: { value: '000000' } })
    fireEvent.click(screen.getByTestId('portal-unlock'))

    const error = await screen.findByTestId('portal-error')
    expect(error).toHaveTextContent('PIN non corretto. Ancora 3 tentativi prima del blocco.')
    expect(error).toHaveAttribute('data-code', 'pin_invalid')
    expect(readPortalKey(TOKEN)).toBeNull()
    expect(screen.queryByTestId('portal-view')).not.toBeInTheDocument()

    // the invalid field must not block the next submit
    fireEvent.change(screen.getByTestId('portal-pin'), { target: { value: '123456' } })
    fireEvent.click(screen.getByTestId('portal-unlock'))
    expect(await screen.findByTestId('portal-view')).toBeInTheDocument()
    // the view shows while the portal's own request starts
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ pin: '123456' })
  })

  it('shows a T0A delivery as returned, without the deposit', async () => {
    writePortalKey(TOKEN, KEY)
    const immediate = { ...delivered, delivery: { ...delivered.delivery, destination: 'immediate', oil_kept_in_stock_kg: undefined } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, immediate)))
    renderPortal()
    expect(await screen.findByTestId('portal-destination')).toHaveTextContent('Restituito')
    expect(screen.queryByTestId('portal-kept-kg')).not.toBeInTheDocument()
  })

  it('asks for the PIN again when the key is no longer valid (a reprint, or 30 minutes)', async () => {
    writePortalKey(TOKEN, KEY)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(401, { detail: 'Inserisci il PIN della ricevuta.', pin_required: true, code: 'pin_required' })))
    renderPortal()

    expect(await screen.findByTestId('portal-session-ended')).toHaveTextContent("inserisci il PIN dell'ultima ricevuta")
    expect(screen.getByTestId('portal-pin')).toBeInTheDocument()
    expect(readPortalKey(TOKEN)).toBeNull()
  })

  it('forgets the partita and the key when the link is revoked or expired', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    writePortalKey(TOKEN, KEY)
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json(200, queued))
      .mockResolvedValueOnce(json(410, { detail: 'Link scaduto o revocato.', code: 'link_gone' })))
    renderPortal()
    await screen.findByTestId('portal-view')

    await act(async () => { vi.advanceTimersByTime(PORTAL_REFRESH_MS) })
    const error = await screen.findByTestId('portal-error')
    expect(error).toHaveTextContent(/Link scaduto o revocato/)
    expect(error).toHaveAttribute('data-code', 'link_gone')
    expect(screen.queryByTestId('portal-view')).not.toBeInTheDocument()
    expect(screen.queryByTestId('portal-session-ended')).not.toBeInTheDocument()
    expect(readPortalKey(TOKEN)).toBeNull()
  })

  it('opens without a PIN with the key of the tab, and "Exit" forgets it', async () => {
    writePortalKey(TOKEN, KEY)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, queued)))
    renderPortal()

    expect(await screen.findByTestId('portal-no-oil')).toBeInTheDocument()
    expect(screen.getByTestId('portal-step-queued')).toHaveAttribute('data-step-status', 'current')
    expect(screen.getByTestId('portal-eta')).toBeInTheDocument()
    expect(screen.queryByTestId('portal-charges')).not.toBeInTheDocument()
    expect(screen.queryByTestId('portal-delivery')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('portal-logout'))
    expect(await screen.findByTestId('portal-pin')).toBeInTheDocument()
    expect(screen.queryByTestId('portal-session-ended')).not.toBeInTheDocument()
    expect(readPortalKey(TOKEN)).toBeNull()
  })

  it('shows a partita in milling since its real start, with the expected end', async () => {
    writePortalKey(TOKEN, KEY)
    const milling = { ...queued, partita: { ...queued.partita, status: 'milling',
      eta: { estimated_wait_minutes: 0, estimated_start_at: '2026-11-12T11:00:00+01:00', estimated_end_at: '2099-11-12T11:50:00+01:00' } } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, milling)))
    const { unmount } = renderPortal()
    const eta = await screen.findByTestId('portal-eta')
    expect(eta).toHaveTextContent('In molituradalle 11:00')
    expect(eta).toHaveTextContent('Fine prevista12/11/99, 11:50')
    expect(eta).not.toHaveTextContent('Inizio previsto')
    unmount()
    // an end already past while the page stays open: "a momenti", never a time gone by
    const late = { ...milling, partita: { ...milling.partita, eta: { ...milling.partita.eta, estimated_end_at: '2026-11-12T11:50:00+01:00' } } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, late)))
    renderPortal()
    expect(await screen.findByTestId('portal-eta')).toHaveTextContent('Fine previstaA momenti')
  })

  it('reloads every 60 seconds while the partita waits, not once it is collected', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    writePortalKey(TOKEN, KEY)
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, queued)).mockResolvedValueOnce(json(200, delivered))
    vi.stubGlobal('fetch', fetchMock)
    renderPortal()
    await screen.findByTestId('portal-no-oil')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await act(async () => { vi.advanceTimersByTime(PORTAL_REFRESH_MS) })
    await screen.findByTestId('portal-kept-kg') // the refreshed partita: collected, in deposit
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(headerOf(fetchMock.mock.calls[1], 'X-Portal-Key')).toBe(KEY)

    await act(async () => { vi.advanceTimersByTime(3 * PORTAL_REFRESH_MS) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('downloads the receipt with the key and the language', async () => {
    writePortalKey(TOKEN, KEY)
    const pdf = {
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="ricevuta-2026-27-7.pdf"' }),
      blob: async () => new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    }
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, delivered)).mockResolvedValueOnce(pdf)
    vi.stubGlobal('fetch', fetchMock)
    renderPortal()
    fireEvent.click(await receiptButton())

    await waitFor(() => expect(openPdf).toHaveBeenCalledTimes(1))
    const call = fetchMock.mock.calls[1]
    expect(call[0]).toBe('/api/v1/public/links/tok-abc/portal/receipt/?lang=it')
    expect(headerOf(call, 'X-Portal-Key')).toBe(KEY)
    expect(openPdf.mock.calls[0][1]).toEqual({ filename: 'ricevuta-2026-27-7.pdf' })
    expect(openPdf.mock.calls[0][0]).toBeInstanceOf(Blob)
  })

  it('says when the receipt cannot be downloaded, and keeps saying it after the refresh', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    writePortalKey(TOKEN, KEY)
    const milling = { ...queued, partita: { ...queued.partita, status: 'milling' } }
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json(200, queued))
      .mockResolvedValueOnce(json(500, {}))
      .mockResolvedValueOnce(json(200, milling)))
    renderPortal()
    fireEvent.click(await receiptButton())
    expect(await screen.findByTestId('portal-error')).toHaveTextContent('Impossibile scaricare la ricevuta.')

    await act(async () => { vi.advanceTimersByTime(PORTAL_REFRESH_MS) })
    // the partita read again, now in milling: the failure stays on screen
    await waitFor(() => expect(screen.getByTestId('portal-step-milling')).toHaveAttribute('data-step-status', 'current'))
    expect(screen.getByTestId('portal-error')).toHaveTextContent('Impossibile scaricare la ricevuta.')
    expect(openPdf).not.toHaveBeenCalled()
  })

  it('says the link is gone when the refresh finds it revoked after a failed receipt', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    writePortalKey(TOKEN, KEY)
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json(200, queued))
      .mockResolvedValueOnce(json(500, {}))
      .mockResolvedValueOnce(json(410, { detail: 'Link scaduto o revocato.', code: 'link_gone' })))
    renderPortal()
    fireEvent.click(await receiptButton())
    expect(await screen.findByTestId('portal-error')).toHaveTextContent('Impossibile scaricare la ricevuta.')

    await act(async () => { vi.advanceTimersByTime(PORTAL_REFRESH_MS) })
    await waitFor(() => expect(screen.getByTestId('portal-error')).toHaveAttribute('data-code', 'link_gone'))
    expect(screen.getByTestId('portal-error')).toHaveTextContent(/Link scaduto o revocato/)
    expect(screen.getByTestId('portal-error')).not.toHaveTextContent('Impossibile scaricare la ricevuta.')
    expect(screen.queryByTestId('portal-view')).not.toBeInTheDocument()
    expect(readPortalKey(TOKEN)).toBeNull()
  })

  it('opens another link fresh: its own PIN, nothing of the partita, failure or key of the previous one', async () => {
    writePortalKey(TOKEN, KEY)
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, queued)).mockResolvedValueOnce(json(500, {})).mockResolvedValue(json(200, queued))
    vi.stubGlobal('fetch', fetchMock)
    const { rerender } = renderPortal()
    fireEvent.click(await receiptButton())
    expect(await screen.findByTestId('portal-error')).toHaveTextContent('Impossibile scaricare la ricevuta.')

    rerender(<CustomerPortal token="tok-other" />)
    expect(await screen.findByTestId('portal-pin')).toHaveValue('')
    expect(screen.queryByTestId('portal-view')).not.toBeInTheDocument()
    expect(screen.queryByTestId('portal-error')).not.toBeInTheDocument()
    // the other link is never read with the key of the first one
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      '/api/v1/public/links/tok-abc/portal/',
      '/api/v1/public/links/tok-abc/portal/receipt/?lang=it',
    ])
    expect(readPortalKey('tok-other')).toBeNull()
    expect(readPortalKey(TOKEN)).toBe(KEY)
  })

  it('does not say the session ended on another link', async () => {
    writePortalKey(TOKEN, KEY)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(401, { detail: 'Inserisci il PIN della ricevuta.', pin_required: true, code: 'pin_required' })))
    const { rerender } = renderPortal()
    expect(await screen.findByTestId('portal-session-ended')).toBeInTheDocument()
    rerender(<CustomerPortal token="tok-other" />)
    expect(screen.getByTestId('portal-pin')).toBeInTheDocument()
    expect(screen.queryByTestId('portal-session-ended')).not.toBeInTheDocument()
  })

  it('forgets a failed refresh on "Exit"', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    writePortalKey(TOKEN, KEY)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(200, queued)).mockResolvedValueOnce(json(500, {})))
    renderPortal()
    await screen.findByTestId('portal-view')

    await act(async () => { vi.advanceTimersByTime(PORTAL_REFRESH_MS) })
    expect(await screen.findByTestId('portal-error')).toHaveTextContent("Impossibile caricare l'area cliente.")
    fireEvent.click(screen.getByTestId('portal-logout'))
    expect(await screen.findByTestId('portal-pin')).toBeInTheDocument()
    expect(screen.queryByTestId('portal-error')).not.toBeInTheDocument()
  })

  it('takes the refusal of the link away while a new PIN is checked', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    writePortalKey(TOKEN, KEY)
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json(200, queued))
      .mockResolvedValueOnce(json(410, { detail: 'Link scaduto o revocato.', code: 'link_gone' }))
      .mockReturnValueOnce(new Promise(() => {})))
    renderPortal()
    await screen.findByTestId('portal-view')

    await act(async () => { vi.advanceTimersByTime(PORTAL_REFRESH_MS) })
    expect(await screen.findByTestId('portal-error')).toHaveAttribute('data-code', 'link_gone')
    fireEvent.change(screen.getByTestId('portal-pin'), { target: { value: '123456' } })
    fireEvent.click(screen.getByTestId('portal-unlock'))
    await waitFor(() => expect(screen.queryByTestId('portal-error')).not.toBeInTheDocument())
  })
})
