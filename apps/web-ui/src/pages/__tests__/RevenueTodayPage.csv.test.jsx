import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../notifications/NotificationProvider', () => ({ useNotificationContext: () => ({ addToast: () => {} }) }))

import { renderUi } from '../../test/renderUi'
import RevenueTodayPage from '../RevenueTodayPage'

// The revenue's CSV: one line per customer, ";" and the decimal comma for an Italian spreadsheet,
// the amounts as the API's decimal strings, the file named for the period.
const MARIO = {
  customer_id: 1, customer_number: 'C0001', customer_name: 'Mario Rossi', total_kg: '499.750', price_per_kg: '0.15', amount_due: '74.97',
  mixed_prices: false,
  weighings: [
    { id: 1, occurred_at: '2026-11-13T05:00:00Z', net_kg: '312.500', price_per_kg: '0.1500', amount: '46.88' },
    { id: 2, occurred_at: '2026-11-13T05:20:00Z', net_kg: '187.250', price_per_kg: '0.1500', amount: '28.09' },
  ],
  partita_lines: [],
}
const ANNA = {
  customer_id: 2, customer_number: 'C0002', customer_name: 'Anna De Luca', total_kg: '1200.000', price_per_kg: null, amount_due: '1234.50',
  mixed_prices: true,
  weighings: [
    { id: 3, occurred_at: '2026-11-13T06:20:00Z', net_kg: '600.000', price_per_kg: '1.0000', amount: '600.00' },
    { id: 4, occurred_at: '2026-11-13T06:40:00Z', net_kg: '600.000', price_per_kg: '1.0575', amount: '634.50' },
  ],
  partita_lines: [],
}

let files
beforeEach(() => {
  files = []
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (String(url).includes('/revenue/customers/?')) {
      return { ok: true, status: 200, headers: new Headers(), json: async () => ({ customers: [MARIO, ANNA], totals: { customers: 2, total_kg: '1699.750', amount_due: '1309.47' } }) }
    }
    throw new Error(`request not expected: ${url}`)
  }))
  URL.createObjectURL = vi.fn((blob) => {
    files.push(blob)
    return 'blob:revenue'
  })
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
    files.at(-1).fileName = this.download
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('the revenue CSV', () => {
  it('has a line per customer with the amounts of the screen, and the period in its name', async () => {
    renderUi(<RevenueTodayPage user={{ role: 'office' }} />, { route: '/revenue_today?date_from=2026-11-13&date_to=2026-11-13' })
    expect(await screen.findByTestId('revenue-row-C0002')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('revenue-export'))
    await waitFor(() => expect(files).toHaveLength(1))
    expect(files[0].fileName).toBe('ricavi_2026-11-13.csv')
    const text = await files[0].text()
    const lines = text.replace(/^\uFEFF/, '').split('\r\n')
    expect(lines[0]).toBe('codice cliente;cliente;kg;prezzo €/kg;importo €')
    // the API's decimal strings with the decimal comma, never JavaScript numbers
    expect(lines.slice(1).sort()).toEqual([
      'C0001;Mario Rossi;499,750;0,15;74,97',
      'C0002;Anna De Luca;1200,000;;1234,50',
    ])
  })
})
