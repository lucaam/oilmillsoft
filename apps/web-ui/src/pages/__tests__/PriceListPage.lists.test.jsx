import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderUi } from '../../test/renderUi'
import PriceListPage from '../PriceListPage'

// The price lists of the administrators: a new list or a copy, an item added, a list deleted after
// the confirmation; a list used by closed charges frozen; the office reads only; a failed read.
const ADMIN = { id: 1, role: 'admin' }
const OFFICE = { id: 3, role: 'office' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const item = (fields) => ({
  id: 1, kind: 'milling', code: 'MOL', name: 'Molitura', unit: 'kg', price_member: '0.1500', price_non_member: '0.2000',
  minimum_quantity: null, minimum_amount: null, auto_apply: false, is_active: true, position: 0, vat_rate: null, by_product: null, ...fields,
})
const LIST = {
  id: 4, name: 'Listino 2026', valid_from: '2026-07-01', notes: '', molenda_mode: '', molenda_percent: null, oil_value_per_kg: null,
  molenda_kg_per_quintal: null, in_use: false, is_current: true, default_vat_rate: '4.00', prices_include_vat: true, items: [item()],
}
const OLD = { ...LIST, id: 2, name: 'Listino 2025', valid_from: '2025-07-01', is_current: false, items: [] }

function server(routes) {
  const writes = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path, body: init.body ? JSON.parse(init.body) : null })
    for (const [pattern, answer] of routes) {
      if (pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer({ method, path }) : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    throw new Error(`request not expected: ${method} ${path}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, writes }
}
const reads = (fetchMock, path) => fetchMock.mock.calls.filter(([url, init]) => String(url).endsWith(`/api/v1${path}`) && (init?.method ?? 'GET') === 'GET')

afterEach(() => vi.unstubAllGlobals())

describe('the price lists of the administrators', () => {
  it('make a new list valid from a day, and open it', async () => {
    const NEW = { ...LIST, id: 9, name: 'Listino 2027', valid_from: '2027-07-01', is_current: false, items: [] }
    let lists = [LIST]
    const { writes, fetchMock } = server([
      [/^GET \/price-lists\/$/, () => lists],
      [/^GET \/price-lists\/4\/$/, LIST],
      [/^GET \/price-lists\/9\/$/, NEW],
      [/^POST \/price-lists\/$/, () => {
        lists = [LIST, NEW]
        return [NEW, 201]
      }],
    ])
    renderUi(<PriceListPage user={ADMIN} />)
    expect(await screen.findByTestId('price-item-row-MOL')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('price-list-new'))
    const form = await screen.findByTestId('price-list-form')
    fireEvent.change(within(form).getByTestId('price-list-form-name'), { target: { value: 'Listino 2027' } })
    fireEvent.change(within(form).getByTestId('price-list-form-valid-from'), { target: { value: '2027-07-01' } })
    fireEvent.click(within(form).getByTestId('price-list-form-save'))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/price-lists/', body: { name: 'Listino 2027', valid_from: '2027-07-01', notes: '' } }]))
    await waitFor(() => expect(screen.queryByTestId('price-list-form')).toBeNull())
    await waitFor(() => expect(reads(fetchMock, '/price-lists/9/').length).toBeGreaterThan(0))
  })

  it('copy the list shown into a new one', async () => {
    const { writes } = server([
      [/^GET \/price-lists\/$/, [LIST]],
      [/^GET \/price-lists\/4\/$/, LIST],
      [/^POST \/price-lists\/$/, [{ ...LIST, id: 9 }, 201]],
      [/^GET \/price-lists\/9\/$/, { ...LIST, id: 9 }],
    ])
    renderUi(<PriceListPage user={ADMIN} />)
    await screen.findByTestId('price-item-row-MOL')
    fireEvent.click(screen.getByTestId('price-list-copy'))
    const form = await screen.findByTestId('price-list-form')
    expect(within(form).getByTestId('price-list-form-name')).toHaveValue('Listino 2026')
    fireEvent.change(within(form).getByTestId('price-list-form-valid-from'), { target: { value: '2027-07-01' } })
    fireEvent.click(within(form).getByTestId('price-list-form-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ name: 'Listino 2026', valid_from: '2027-07-01', notes: '', copy_from: 4 })
  })

  it('add a container item with its prices as decimal strings', async () => {
    const { writes } = server([
      [/^GET \/price-lists\/$/, [LIST]],
      [/^GET \/price-lists\/4\/$/, LIST],
      [/^POST \/price-lists\/4\/items\/$/, [item({ id: 5, kind: 'container', code: 'LAT5' }), 201]],
    ])
    renderUi(<PriceListPage user={ADMIN} />)
    await screen.findByTestId('price-item-row-MOL')
    fireEvent.click(screen.getByTestId('price-item-new'))
    const flyout = await screen.findByTestId('price-item-flyout')
    fireEvent.change(within(flyout).getByTestId('price-item-code'), { target: { value: 'LAT5' } })
    fireEvent.change(within(flyout).getByTestId('price-item-name'), { target: { value: 'Latta da 5 L' } })
    fireEvent.change(within(flyout).getByTestId('price-item-price-member'), { target: { value: '4.5' } })
    fireEvent.change(within(flyout).getByTestId('price-item-price-non-member'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('price-item-vat-rate'), { target: { value: '22' } })
    fireEvent.click(within(flyout).getByTestId('price-item-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({
      method: 'POST', path: '/price-lists/4/items/',
      body: { kind: 'container', code: 'LAT5', name: 'Latta da 5 L', unit: 'piece', price_member: '4.5', price_non_member: '5',
        minimum_quantity: null, minimum_amount: null, auto_apply: false, is_active: true, position: 1, vat_rate: '22.00', by_product: null },
    })
    await waitFor(() => expect(screen.queryByTestId('price-item-flyout')).toBeNull())
  })

  it('delete a list only after the confirmation', async () => {
    const { writes } = server([
      [/^GET \/price-lists\/$/, [LIST, OLD]],
      [/^GET \/price-lists\/4\/$/, LIST],
      [/^DELETE \/price-lists\/4\/$/, [null, 204]],
    ])
    renderUi(<PriceListPage user={ADMIN} />)
    await screen.findByTestId('price-item-row-MOL')
    fireEvent.click(screen.getByTestId('price-list-delete'))
    fireEvent.click(await screen.findByTestId('confirmModalCancelButton'))
    expect(writes).toEqual([])
    fireEvent.click(screen.getByTestId('price-list-delete'))
    const confirm = await screen.findByTestId('confirmModalConfirmButton')
    expect(confirm).toHaveTextContent('Elimina listino')
    fireEvent.click(confirm)
    await waitFor(() => expect(writes).toEqual([{ method: 'DELETE', path: '/price-lists/4/', body: null }]))
  })

  it('delete an item only after the confirmation, which names it', async () => {
    const { writes } = server([
      [/^GET \/price-lists\/$/, [LIST]],
      [/^GET \/price-lists\/4\/$/, LIST],
      [/^DELETE \/price-lists\/4\/items\/1\/$/, [null, 204]],
    ])
    renderUi(<PriceListPage user={ADMIN} />)
    fireEvent.click(within(await screen.findByTestId('price-item-row-MOL')).getByTestId('price-item-edit'))
    fireEvent.click(within(await screen.findByTestId('price-item-flyout')).getByTestId('price-item-delete'))
    const modal = await screen.findByTestId('confirm-modal')
    expect(modal).toHaveTextContent('Eliminare la voce MOL?')
    const confirm = within(modal).getByTestId('confirmModalConfirmButton')
    expect(confirm).toHaveTextContent('Elimina voce')
    expect(writes).toEqual([])
    fireEvent.click(confirm)
    await waitFor(() => expect(writes).toEqual([{ method: 'DELETE', path: '/price-lists/4/items/1/', body: null }]))
  })

  it('change only the by-products and the finished products of a list used by closed charges', async () => {
    const NOC = item({ id: 3, kind: 'by_product', code: 'NOC20', name: 'Nocciolino', unit: 'piece', by_product: 2, vat_rate: '22.00' })
    server([
      [/^GET \/price-lists\/$/, [LIST]],
      [/^GET \/price-lists\/4\/$/, { ...LIST, in_use: true, items: [item(), NOC] }],
      [/^GET \/byproducts\/$/, [{ id: 2, code: 'NOC', name: 'Nocciolino' }]],
    ])
    renderUi(<PriceListPage user={ADMIN} />)
    expect(await screen.findByTestId('price-in-use-callout')).toBeInTheDocument()
    // the milling and the services price closed charges: frozen
    expect(within(screen.getByTestId('price-item-row-MOL')).queryByTestId('price-item-edit')).toBeNull()
    expect(within(screen.getByTestId('price-item-row-NOC20')).getByTestId('price-item-edit')).toBeInTheDocument()
    expect(screen.queryByTestId('price-list-delete')).toBeNull()
    expect(screen.getByTestId('price-list-copy')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('price-item-new'))
    const flyout = await screen.findByTestId('price-item-flyout')
    const kinds = [...within(flyout).getByTestId('price-item-kind').querySelectorAll('option')].map((option) => option.value)
    expect(kinds).toEqual(['by_product', 'finished_product'])
  })
})

describe('the price lists for the office', () => {
  it('are read only', async () => {
    server([[/^GET \/price-lists\/$/, [LIST]], [/^GET \/price-lists\/4\/$/, LIST]])
    renderUi(<PriceListPage user={OFFICE} />)
    expect(await screen.findByTestId('price-item-row-MOL')).toBeInTheDocument()
    expect(screen.getByTestId('price-list-read-only')).toBeInTheDocument()
    for (const subject of ['price-list-new', 'price-list-copy', 'price-list-delete', 'price-item-new', 'price-item-edit', 'price-molenda-save']) {
      expect(screen.queryByTestId(subject)).toBeNull()
    }
  })

  it('say when there is no list yet', async () => {
    server([[/^GET \/price-lists\/$/, []]])
    renderUi(<PriceListPage user={OFFICE} />)
    expect(await screen.findByTestId('price-list-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('price-list-error')).toBeNull()
  })

  it('say when the lists cannot be read, never "no list"', async () => {
    server([[/^GET \/price-lists\/$/, [{ detail: 'Errore del server' }, 500]]])
    renderUi(<PriceListPage user={OFFICE} />)
    expect(await screen.findByTestId('price-list-error')).toBeInTheDocument()
    expect(screen.queryByTestId('price-list-empty')).toBeNull()
  })
})

describe('a finished product in the price list', () => {
  it('prices an article per package, with its own VAT rate, and is shown by its kind', async () => {
    const ARTICLE = { id: 12, code: 'EVO075', name: 'Olio del Frantoio 0,75 L', category: 'evo', format: { id: 7, code: 'BOT075' }, is_active: true }
    const ITEM = item({ id: 6, kind: 'finished_product', code: 'EVO075', name: 'Olio del Frantoio 0,75 L', unit: 'piece', price_member: '12.0000',
      price_non_member: '12.0000', vat_rate: '4.00', product_article: 12 })
    let detail = LIST
    const { writes } = server([
      [/^GET \/price-lists\/$/, [LIST]],
      [/^GET \/price-lists\/4\/$/, () => detail],
      [/^GET \/labels\/articles\/\?page_size=200$/, { count: 1, next: null, previous: null, results: [ARTICLE] }],
      [/^POST \/price-lists\/4\/items\/$/, () => {
        detail = { ...LIST, items: [...LIST.items, ITEM] }
        return [ITEM, 201]
      }],
    ])
    renderUi(<PriceListPage user={ADMIN} />)
    await screen.findByTestId('price-item-row-MOL')
    fireEvent.click(screen.getByTestId('price-item-new'))
    const flyout = await screen.findByTestId('price-item-flyout')
    fireEvent.change(within(flyout).getByTestId('price-item-kind'), { target: { value: 'finished_product' } })
    expect(within(flyout).getByTestId('price-item-unit')).toHaveValue('piece')
    expect(within(flyout).queryByTestId('price-item-auto')).toBeNull()
    const article = within(flyout).getByTestId('price-item-article')
    await waitFor(() => expect(within(article).getByRole('option', { name: 'EVO075 · Olio del Frantoio 0,75 L' })).toBeInTheDocument())
    fireEvent.change(article, { target: { value: '12' } })
    fireEvent.change(within(flyout).getByTestId('price-item-code'), { target: { value: 'EVO075' } })
    fireEvent.change(within(flyout).getByTestId('price-item-name'), { target: { value: 'Olio del Frantoio 0,75 L' } })
    fireEvent.change(within(flyout).getByTestId('price-item-price-member'), { target: { value: '12' } })
    fireEvent.change(within(flyout).getByTestId('price-item-price-non-member'), { target: { value: '12' } })
    expect(within(flyout).getByTestId('price-item-save')).toBeDisabled() // its own VAT rate first
    fireEvent.change(within(flyout).getByTestId('price-item-vat-rate'), { target: { value: '4' } })
    fireEvent.click(within(flyout).getByTestId('price-item-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ kind: 'finished_product', unit: 'piece', auto_apply: false, vat_rate: '4.00', product_article: 12, by_product: null })
    expect(await screen.findByTestId('price-item-row-EVO075')).toHaveTextContent('Prodotto finito')
  })
})

describe('the refusal of an item without its own VAT rate', () => {
  it('names neither kind alone: a finished product needs it as much as a by-product', async () => {
    const ARTICLE = { id: 12, code: 'EVO075', name: 'Olio del Frantoio 0,75 L', is_active: true }
    server([
      [/^GET \/price-lists\/$/, [LIST]],
      [/^GET \/price-lists\/4\/$/, LIST],
      [/^GET \/labels\/articles\/\?page_size=200$/, { count: 1, next: null, previous: null, results: [ARTICLE] }],
      [/^POST \/price-lists\/4\/items\/$/, [{ detail: "La voce non ha l'aliquota IVA.", code: 'vat_rate_required', field: 'vat_rate' }, 400]],
    ])
    renderUi(<PriceListPage user={ADMIN} />)
    await screen.findByTestId('price-item-row-MOL')
    fireEvent.click(screen.getByTestId('price-item-new'))
    const flyout = await screen.findByTestId('price-item-flyout')
    fireEvent.change(within(flyout).getByTestId('price-item-kind'), { target: { value: 'finished_product' } })
    await waitFor(() => expect(within(within(flyout).getByTestId('price-item-article')).getAllByRole('option').length).toBeGreaterThan(0))
    fireEvent.change(within(flyout).getByTestId('price-item-article'), { target: { value: '12' } })
    fireEvent.change(within(flyout).getByTestId('price-item-code'), { target: { value: 'EVO075' } })
    fireEvent.change(within(flyout).getByTestId('price-item-name'), { target: { value: 'Olio' } })
    fireEvent.change(within(flyout).getByTestId('price-item-price-member'), { target: { value: '12' } })
    fireEvent.change(within(flyout).getByTestId('price-item-price-non-member'), { target: { value: '12' } })
    fireEvent.change(within(flyout).getByTestId('price-item-vat-rate'), { target: { value: '4' } })
    fireEvent.click(within(flyout).getByTestId('price-item-save'))
    expect(await within(flyout).findByTestId('price-item-error'))
      .toHaveTextContent("Indica l'aliquota IVA della voce: per sottoprodotti e prodotti finiti non vale quella predefinita.")
  })
})
