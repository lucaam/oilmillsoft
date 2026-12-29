import { fireEvent, screen, waitFor } from '@testing-library/react'
import { cleanNotifications, notificationsStore } from '@mantine/notifications'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConnectivityProvider } from '../../../offline/ConnectivityProvider'
import { resetNetworkForTests } from '../../../offline/network'
import { renderUi } from '../../../test/renderUi'

const toasts = () => notificationsStore.getState().notifications

import undoStore from '../../../lib/undoStore'
import PriceEditor from '../PriceEditor'
import WeighingDetailFlyout from '../WeighingDetailFlyout'

// Seed weighing e2e-W5: 410 kg. Prices per kg have 4 decimals with the price list (a price
// per quintal divided by 100).
const weighing = (price, change = {}) => ({ id: 5, version: 4, net_kg: '410.000', applied_price_per_kg: price, is_validated: false, ...change })
const renderEditor = (price, { onSaved = vi.fn(), change } = {}) => renderUi(
  <PriceEditor weighing={weighing(price, change)} onSaved={onSaved} />, { router: false },
)
const answer = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })

afterEach(() => {
  cleanNotifications()
})

describe('PriceEditor', () => {
  it.each([
    ['0.1500', '0.15', '61.50'], // the trailing zeros go
    ['0.1350', '0.135', '55.35'],
    ['0.1235', '0.1235', '50.64'], // half up at the cent, like the backend (float: 50.63)
    ['0.20', '0.20', '82.00'],
    [null, '', ''],
  ])('shows the API price %s as %s with the total %s', (apiPrice, shown, total) => {
    renderEditor(apiPrice)
    expect(screen.getByTestId('weighing-price')).toHaveDisplayValue(shown)
    expect(screen.getByTestId('weighing-total')).toHaveDisplayValue(total)
  })

  it('turns a typed total into the price per kg with 4 decimals, not to the cent', () => {
    renderEditor('0.15')
    fireEvent.change(screen.getByTestId('weighing-total'), { target: { value: '55.35' } })
    expect(screen.getByTestId('weighing-price')).toHaveDisplayValue('0.135')
    fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0,25' } })
    expect(screen.getByTestId('weighing-total')).toHaveDisplayValue('102.50')
  })

  it('saves the price as a decimal string with If-Match on the version it shows', async () => {
    const fetchMock = vi.fn().mockResolvedValue(answer({ id: 5, version: 5 }))
    vi.stubGlobal('fetch', fetchMock)
    const onSaved = vi.fn()
    renderEditor('0.15', { onSaved })

    fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.25' } })
    fireEvent.click(screen.getByTestId('weighing-price-save'))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/weighings/5/')
    expect(options.method).toBe('PATCH')
    expect(options.headers['If-Match']).toBe('"4"')
    expect(JSON.parse(options.body)).toEqual({ applied_price_per_kg: '0.25' })
    expect(toasts().at(-1)).toMatchObject({ color: 'green', title: 'Prezzo salvato' })
  })

  it('sends the reason typed with the price, and empties it once saved', async () => {
    const fetchMock = vi.fn().mockResolvedValue(answer({ id: 5, version: 5 }))
    vi.stubGlobal('fetch', fetchMock)
    renderEditor('0.15')
    fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.25' } })
    fireEvent.change(screen.getByTestId('weighing-price-reason'), { target: { value: 'Accordo col cliente' } })
    fireEvent.click(screen.getByTestId('weighing-price-save'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ applied_price_per_kg: '0.25', reason: 'Accordo col cliente' })
    await waitFor(() => expect(screen.getByTestId('weighing-price-reason')).toHaveDisplayValue(''))
  })

  it('shows the refusal of the reason under its field', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({ detail: 'Il motivo è un testo di al massimo 300 caratteri.', code: 'invalid_reason', field: 'reason' }, 400)))
    renderEditor('0.15')
    fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.25' } })
    fireEvent.change(screen.getByTestId('weighing-price-reason'), { target: { value: 'x' } })
    fireEvent.click(screen.getByTestId('weighing-price-save'))
    expect(await screen.findByText('Il motivo è al massimo di 300 caratteri.')).toBeInTheDocument()
    expect(screen.queryByTestId('weighing-price-error')).not.toBeInTheDocument()
  })

  it('says the weighing changed meanwhile (412) and has the page read it again', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({ detail: 'cambiata', code: 'version_mismatch', current_version: 6 }, 412)))
    const onSaved = vi.fn()
    renderEditor('0.15', { onSaved })
    fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.30' } })
    fireEvent.click(screen.getByTestId('weighing-price-save'))

    expect(await screen.findByTestId('weighing-price-error')).toHaveTextContent(/modificat|changed/i)
    expect(onSaved).toHaveBeenCalledWith({ conflict: true })
  })

  it('in the flyout, the 412 stays visible after the reload brings the new version', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({ detail: 'cambiata', code: 'version_mismatch', current_version: 6 }, 412)))
    const perms = { price: true, editValidated: true }
    const flyout = (w) => (
      <ConnectivityProvider user={{ id: 1, role: 'admin' }}>
        <WeighingDetailFlyout weighing={w} perms={perms} onClose={() => {}} onPriceSaved={() => {}} />
      </ConnectivityProvider>
    )
    const { rerender } = renderUi(flyout(weighing('0.15')))
    fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.30' } })
    fireEvent.click(screen.getByTestId('weighing-price-save'))
    expect(await screen.findByTestId('weighing-price-conflict')).toHaveTextContent(/modificat|changed/i)
    expect(screen.queryByTestId('weighing-price-error')).toBeNull()

    // the page reloads it: another device's price, a new version, the editor on it
    rerender(flyout(weighing('0.3100', { version: 6 })))
    expect(screen.getByTestId('weighing-price')).toHaveDisplayValue('0.31')
    expect(screen.getByTestId('weighing-price-conflict')).toBeInTheDocument()

    // another weighing: the message was not about it
    rerender(flyout(weighing('0.20', { id: 9, version: 1 })))
    expect(screen.queryByTestId('weighing-price-conflict')).toBeNull()
  })

  describe('a new version from the server (another device, the live refresh)', () => {
    const editor = (w, onSaved = vi.fn()) => <PriceEditor weighing={w} onSaved={onSaved} />

    it('keeps an edit in progress and saves it on the version it was typed on: 412, not lost', async () => {
      const fetchMock = vi.fn().mockResolvedValue(answer({ detail: 'cambiata', code: 'version_mismatch', current_version: 5 }, 412))
      vi.stubGlobal('fetch', fetchMock)
      const { rerender } = renderUi(editor(weighing('0.15')), { router: false })
      fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.40' } })

      rerender(editor(weighing('0.3100', { version: 5 })))
      expect(screen.getByTestId('weighing-price')).toHaveDisplayValue('0.40')

      fireEvent.click(screen.getByTestId('weighing-price-save'))
      expect(await screen.findByTestId('weighing-price-error')).toHaveTextContent(/modificat|changed/i)
      expect(fetchMock.mock.calls[0][1].headers['If-Match']).toBe('"4"')
      // after the 412 the editor starts again from the server's price
      expect(screen.getByTestId('weighing-price')).toHaveDisplayValue('0.31')
      expect(screen.getByTestId('weighing-total')).toHaveDisplayValue('127.10')
    })

    it('moves an untouched editor to the server\'s price and version', async () => {
      const fetchMock = vi.fn().mockResolvedValue(answer({ id: 5, version: 6 }))
      vi.stubGlobal('fetch', fetchMock)
      const { rerender } = renderUi(editor(weighing('0.15')), { router: false })

      rerender(editor(weighing('0.3100', { version: 5 })))
      expect(screen.getByTestId('weighing-price')).toHaveDisplayValue('0.31')
      expect(screen.getByTestId('weighing-total')).toHaveDisplayValue('127.10')

      fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.32' } })
      fireEvent.click(screen.getByTestId('weighing-price-save'))
      await waitFor(() => expect(fetchMock).toHaveBeenCalled())
      expect(fetchMock.mock.calls[0][1].headers['If-Match']).toBe('"5"')
    })

    it('saves twice in a row on the version the first save returned', async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(answer({ id: 5, version: 5 }))
        .mockResolvedValueOnce(answer({ id: 5, version: 6 }))
      vi.stubGlobal('fetch', fetchMock)
      const onSaved = vi.fn()
      renderUi(editor(weighing('0.15'), onSaved), { router: false })

      fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.25' } })
      fireEvent.click(screen.getByTestId('weighing-price-save'))
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
      fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.26' } })
      fireEvent.click(screen.getByTestId('weighing-price-save'))
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2))
      expect(fetchMock.mock.calls.map(([, options]) => options.headers['If-Match'])).toEqual(['"4"', '"5"'])
    })
  })

  describe('back to the list price', () => {
    afterEach(() => undoStore.clearLastAction())

    it('clears a price typed by hand with If-Match, shows the list\'s and registers the undo on the new version', async () => {
      const fetchMock = vi.fn().mockResolvedValue(answer({ id: 5, version: 5, applied_price_per_kg: '0.1200', price_source: 'auto' }))
      vi.stubGlobal('fetch', fetchMock)
      const onSaved = vi.fn()
      renderEditor('0.1000', { onSaved, change: { price_source: 'manual' } })
      fireEvent.change(screen.getByTestId('weighing-price-reason'), { target: { value: 'Prezzo scritto per errore' } })
      fireEvent.click(screen.getByTestId('weighing-price-list'))
      await waitFor(() => expect(onSaved).toHaveBeenCalled())
      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('/api/v1/weighings/5/')
      expect(options.method).toBe('PATCH')
      expect(options.headers['If-Match']).toBe('"4"')
      expect(JSON.parse(options.body)).toEqual({ applied_price_per_kg: null, reason: 'Prezzo scritto per errore' })
      expect(screen.getByTestId('weighing-price')).toHaveDisplayValue('0.12')
      expect(toasts().at(-1)).toMatchObject({ color: 'green', title: expect.stringMatching(/^Pesata 5: prezzo del listino 0,12\s€\/kg$/) })
      expect(undoStore.getLastAction()).toMatchObject({
        type: 'weighing_list_price',
        page: 'weighings',
        undo: { endpoint: '/weighings/5/', method: 'PATCH', body: { applied_price_per_kg: '0.1000' }, ifMatch: 5 },
      })
      expect(undoStore.getLastAction().description).toMatch(/^Rimetti alla pesata 5 il prezzo scritto a mano 0,10\s€\/kg$/)
    })

    it('saves an emptied price as the list\'s: an automatic one with no undo, one typed by hand with its undo', async () => {
      const fetchMock = vi.fn().mockResolvedValue(answer({ id: 5, version: 5, applied_price_per_kg: '0.1200', price_source: 'auto' }))
      vi.stubGlobal('fetch', fetchMock)
      const auto = renderEditor('0.1200', { change: { price_source: 'auto' } })
      fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '' } })
      expect(screen.getByTestId('weighing-price-save')).toBeEnabled()
      fireEvent.click(screen.getByTestId('weighing-price-save'))
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ applied_price_per_kg: null })
      await waitFor(() => expect(screen.getByTestId('weighing-price')).toHaveDisplayValue('0.12'))
      expect(undoStore.getLastAction()).toBeNull()
      auto.unmount()

      renderEditor('0.1000', { change: { price_source: 'manual' } })
      fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '' } })
      fireEvent.click(screen.getByTestId('weighing-price-save'))
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
      expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ applied_price_per_kg: null })
      await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ undo: { body: { applied_price_per_kg: '0.1000' }, ifMatch: 5 } }))
    })

    it('registers no undo when the server refuses it (charges closed)', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({ detail: 'Gli addebiti della partita sono chiusi.', code: 'charges_closed' }, 409)))
      renderEditor('0.1000', { change: { price_source: 'manual' } })
      fireEvent.click(screen.getByTestId('weighing-price-list'))
      expect(await screen.findByTestId('weighing-price-error')).toHaveTextContent('Gli addebiti della partita sono chiusi.')
      expect(undoStore.getLastAction()).toBeNull()
    })

    it('is offered only for a saved price typed by hand, never on the mill\'s own olives nor while editing', () => {
      const { unmount } = renderEditor('0.1200', { change: { price_source: 'auto' } })
      expect(screen.queryByTestId('weighing-price-list')).toBeNull()
      unmount()
      const own = renderEditor('0.1000', { change: { price_source: 'manual', account: 'own' } })
      expect(screen.queryByTestId('weighing-price-list')).toBeNull()
      own.unmount()
      renderEditor('0.1000', { change: { price_source: 'manual' } })
      expect(screen.getByTestId('weighing-price-list')).toBeInTheDocument()
      fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.11' } })
      expect(screen.queryByTestId('weighing-price-list')).toBeNull()
    })
  })

  it('does not save an invalid price', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderEditor('0.15')
    fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.12345' } })
    expect(screen.getByTestId('weighing-price-save')).toBeDisabled()
    fireEvent.click(screen.getByTestId('weighing-price-save'))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('is online only: offline the fields and the save are disabled, with the reason written', () => {
    // the browser says offline, and the provider (as in the app) passes it on
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    resetNetworkForTests()
    renderEditorOffline()
    expect(screen.getByTestId('weighing-price')).toBeDisabled()
    expect(screen.getByTestId('weighing-price-save')).toBeDisabled()
    expect(screen.getByTestId('weighing-price-save-offline-reason')).toHaveTextContent(/offline/i)
  })
})

function renderEditorOffline() {
  return renderUi(
    <ConnectivityProvider user={{ id: 1, role: 'office', username: 'e2e.office' }}>
      <PriceEditor weighing={weighing('0.15')} onSaved={vi.fn()} />
    </ConnectivityProvider>,
  )
}
