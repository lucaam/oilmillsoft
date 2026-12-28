import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

import PriceListPage from '../PriceListPage'

// Review of wave E, C2 (amministrazione-revisione-ondata-e.md): the price list says whether its
// prices include VAT (the administrative policy) and every item has its VAT rate, empty for the
// default one.
const respond = (data, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }))
const item = (fields) => ({
  id: 1, kind: 'milling', code: 'MOL', name: 'Molitura', unit: 'kg', price_member: '0.1500', price_non_member: '0.2000',
  minimum_quantity: null, minimum_amount: null, auto_apply: false, is_active: true, position: 0, vat_rate: null, ...fields,
})
const list = (extra = {}) => ({
  id: 4, name: 'Listino 2026', valid_from: '2026-07-01', notes: '', molenda_mode: '', molenda_percent: null, oil_value_per_kg: null,
  in_use: false, is_current: true, default_vat_rate: '4.00', prices_include_vat: true,
  items: [item(), item({ id: 2, kind: 'container', code: 'LAT5', name: 'Latta', unit: 'piece', price_member: '4.0000', price_non_member: '4.0000', vat_rate: '22.00' })],
  ...extra,
})

function server(detail) {
  const writes = []
  vi.stubGlobal('fetch', vi.fn((url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') {
      writes.push({ method, path, body: JSON.parse(init.body) })
      return respond({ ...item(), ...JSON.parse(init.body) })
    }
    if (path === '/price-lists/') return respond([{ ...detail, items: undefined }])
    return respond(detail)
  }))
  return writes
}

afterEach(() => vi.unstubAllGlobals())

describe('PriceListPage, VAT', { timeout: 20_000 }, () => {
  it('says the prices include VAT and shows each item rate or the default', async () => {
    server(list())
    render(<EuiProvider colorMode="light"><PriceListPage user={{ role: 'office' }} /></EuiProvider>)
    const callout = await screen.findByTestId('price-vat-callout')
    await waitFor(() => expect(callout).toHaveAttribute('data-prices-include-vat', 'true'))
    expect(callout).toHaveTextContent('Prezzi IVA inclusa')
    expect(callout).toHaveTextContent('aliquota di default 4 %')
    const rates = screen.getAllByTestId('price-item-vat').map((cell) => cell.textContent)
    expect(rates).toEqual(['default (4 %)', '22 %'])
  })

  it('says when they exclude VAT, and the admin sets an item rate (empty: the default)', async () => {
    const writes = server(list({ prices_include_vat: false }))
    render(<EuiProvider colorMode="light"><PriceListPage user={{ role: 'admin' }} /></EuiProvider>)
    const callout = await screen.findByTestId('price-vat-callout')
    await waitFor(() => expect(callout).toHaveTextContent('Prezzi IVA esclusa'))
    const rows = await screen.findAllByTestId('price-item-edit')
    fireEvent.click(rows[1])
    const flyout = await screen.findByTestId('price-item-flyout')
    const field = within(flyout).getByTestId('price-item-vat-rate')
    expect(field).toHaveValue('22')
    fireEvent.change(field, { target: { value: '101' } })
    expect(within(flyout).getByTestId('price-item-save')).toBeDisabled()
    fireEvent.change(field, { target: { value: '10' } })
    fireEvent.click(within(flyout).getByTestId('price-item-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'PATCH', path: '/price-lists/4/items/2/', body: { vat_rate: '10.00' } })

    fireEvent.click((await screen.findAllByTestId('price-item-edit'))[0])
    const again = await screen.findByTestId('price-item-flyout')
    expect(within(again).getByTestId('price-item-vat-rate')).toHaveValue('')
    fireEvent.click(within(again).getByTestId('price-item-save'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body.vat_rate).toBeNull()
  })
})
