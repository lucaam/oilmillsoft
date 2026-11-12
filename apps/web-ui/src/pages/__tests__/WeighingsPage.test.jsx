import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it, vi } from 'vitest'

const toasts = []
vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import { PriceEditor } from '../WeighingsPage'

// Seed weighing e2e-W5: 410 kg. Prices per kg get 4 decimals with the price list (F3: a price
// per quintal divided by 100); today's API still sends 2.
const weighing = (price) => ({ id: 5, net_kg: '410.000', applied_price_per_kg: price, is_validated: false })
const renderEditor = (price, onSaved = vi.fn()) => render(<EuiProvider colorMode="light"><PriceEditor weighing={weighing(price)} onSaved={onSaved} /></EuiProvider>)

afterEach(() => {
  toasts.length = 0
})

describe('PriceEditor', () => {
  it.each([
    ['0.1500', '0.15', '61.50'], // 4-decimal API: the trailing zeros go
    ['0.1350', '0.135', '55.35'],
    ['0.25', '0.25', '102.50'], // 2-decimal API (today): unchanged
    ['0.20', '0.20', '82.00'],
    [null, '', ''],
  ])('shows the API price %s as %s with the total %s', (apiPrice, shown, total) => {
    renderEditor(apiPrice)
    expect(screen.getByTestId('weighing-price')).toHaveDisplayValue(shown)
    expect(screen.getByTestId('weighing-total')).toHaveDisplayValue(total)
  })

  it('accepts prices to the ten-thousandth of a euro', () => {
    renderEditor('0.25')
    expect(screen.getByTestId('weighing-price')).toHaveAttribute('step', '0.0001')
    expect(screen.getByTestId('weighing-total')).toHaveAttribute('step', '0.01')
  })

  it('saves the typed price as a decimal string', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: 5 }) })
    vi.stubGlobal('fetch', fetchMock)
    const onSaved = vi.fn()
    renderEditor('0.15', onSaved)

    fireEvent.change(screen.getByTestId('weighing-price'), { target: { value: '0.25' } })
    expect(screen.getByTestId('weighing-total')).toHaveDisplayValue('102.50')
    fireEvent.click(screen.getByTestId('weighing-price-save'))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/weighings/5/')
    expect(options.method).toBe('PATCH')
    expect(JSON.parse(options.body)).toEqual({ applied_price_per_kg: '0.25' })
  })
})
