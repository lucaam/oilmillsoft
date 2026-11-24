// The molenda of a price list in kg of oil per quintal of olives (docs/specs/amministrazione-
// revisione-ondata-e.md B7): the mode, its value (0-60) and the PATCH of the list.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../notifications/NotificationProvider', () => ({ useNotificationContext: () => ({ addToast: () => {} }) }))

import { ConnectivityProvider } from '../../offline/ConnectivityProvider'
import PriceListPage from '../PriceListPage'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const ADMIN = { id: 1, role: 'admin', username: 'e2e.admin' }
const LIST = { id: 4, name: 'Listino 2026', valid_from: '2026-07-01', notes: '', molenda_mode: 'percent', molenda_percent: '10.00',
  oil_value_per_kg: null, molenda_kg_per_quintal: null, in_use: false, is_current: true, items: [] }

let requests
beforeEach(() => {
  requests = []
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const method = options.method || 'GET'
    const body = options.body ? JSON.parse(options.body) : undefined
    requests.push({ url: String(url), method, body })
    if (String(url).endsWith('/price-lists/')) return json([LIST])
    if (String(url).includes('/price-lists/4/') && method === 'PATCH') return json({ ...LIST, ...body })
    if (String(url).includes('/price-lists/4/')) return json(LIST)
    if (String(url).includes('/auth/state/')) return json({ authenticated: true, user: ADMIN })
    return json({})
  }))
})
afterEach(() => vi.unstubAllGlobals())

describe('PriceListPage, the molenda per quintal (B7)', { timeout: 20_000 }, () => {
  it('saves the mode and the kg of oil per quintal', async () => {
    render(
      <EuiProvider colorMode="light">
        <ConnectivityProvider user={ADMIN}>
          <PriceListPage user={ADMIN} />
        </ConnectivityProvider>
      </EuiProvider>,
    )
    const panel = await screen.findByTestId('price-molenda-panel')
    fireEvent.click(within(within(panel).getByTestId('price-molenda-mode-quintal')).getByRole('radio'))
    fireEvent.change(within(panel).getByTestId('price-molenda-quintal'), { target: { value: '61' } })
    expect(within(panel).getByTestId('price-molenda-save')).toBeDisabled()
    fireEvent.change(within(panel).getByTestId('price-molenda-quintal'), { target: { value: '1.5' } })
    fireEvent.click(within(panel).getByTestId('price-molenda-save'))
    await waitFor(() => expect(requests.some((request) => request.method === 'PATCH')).toBe(true))
    expect(requests.find((request) => request.method === 'PATCH').body).toMatchObject({ molenda_mode: 'quintal', molenda_kg_per_quintal: '1.5' })
  })
})
