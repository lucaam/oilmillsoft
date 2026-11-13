import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConnectivityProvider } from '../../../offline/ConnectivityProvider'
import { resetNetworkForTests } from '../../../offline/network'

const toasts = []
vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import PriceEditor from '../PriceEditor'
import WeighingDetailFlyout from '../WeighingDetailFlyout'

// Seed weighing e2e-W5: 410 kg. Prices per kg have 4 decimals with the price list (F3: a price
// per quintal divided by 100).
const weighing = (price, change = {}) => ({ id: 5, version: 4, net_kg: '410.000', applied_price_per_kg: price, is_validated: false, ...change })
const renderEditor = (price, { onSaved = vi.fn(), change } = {}) => render(
  <EuiProvider colorMode="light"><PriceEditor weighing={weighing(price, change)} onSaved={onSaved} /></EuiProvider>,
)
const answer = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })

afterEach(() => {
  toasts.length = 0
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
    expect(toasts.at(-1)).toMatchObject({ color: 'success' })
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

  it('in the flyout, the 412 stays visible after the reload remounts the editor on the new version', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({ detail: 'cambiata', code: 'version_mismatch', current_version: 6 }, 412)))
    const perms = { price: true, editValidated: true }
    const flyout = (w) => (
      <EuiProvider colorMode="light">
        <MemoryRouter>
          <ConnectivityProvider user={{ id: 1, role: 'admin' }}>
            <WeighingDetailFlyout weighing={w} perms={perms} onClose={() => {}} onPriceSaved={() => {}} />
          </ConnectivityProvider>
        </MemoryRouter>
      </EuiProvider>
    )
    const { rerender } = render(flyout(weighing('0.15')))
    fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.30' } })
    fireEvent.click(screen.getByTestId('weighing-price-save'))
    expect(await screen.findByTestId('weighing-price-conflict')).toHaveTextContent(/modificat|changed/i)
    expect(screen.queryByTestId('weighing-price-error')).toBeNull()

    // the page reloads it: another device's price, a new version, a new editor
    rerender(flyout(weighing('0.3100', { version: 6 })))
    expect(screen.getByTestId('weighing-price')).toHaveDisplayValue('0.31')
    expect(screen.getByTestId('weighing-price-conflict')).toBeInTheDocument()

    // another weighing: the message was not about it
    rerender(flyout(weighing('0.20', { id: 9, version: 1 })))
    expect(screen.queryByTestId('weighing-price-conflict')).toBeNull()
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
  return render(
    <EuiProvider colorMode="light">
      <OfflineContext>
        <PriceEditor weighing={weighing('0.15')} onSaved={vi.fn()} />
      </OfflineContext>
    </EuiProvider>,
  )
}

function OfflineContext({ children }) {
  return (
    <MemoryRouter>
      <ConnectivityProvider user={{ id: 1, role: 'office', username: 'e2e.office' }}>{children}</ConnectivityProvider>
    </MemoryRouter>
  )
}
