import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const toasts = []
vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import ByProductsPage from '../../../pages/ByProductsPage'
import PriceListPage from '../../../pages/PriceListPage'
import ByProductsPolicyPanel from '../ByProductsPolicyPanel'
import MovementModal from '../MovementModal'
import ProductFlyout from '../ProductFlyout'
import SaleFlyout from '../SaleFlyout'
import { kgOf, parseUnits, parseWeight, signedUnits, sumAmounts } from '../byproductsApi'

// ADM-6 (amministrazione-sian-pacchetti.md §10.5, domain opinion of wave F §3): the page of the
// by-products with its tabs, the sale with its document and confirmations, the movements, the
// policy panel and the by-product kind of the price list.
const wrap = (node) => render(<EuiProvider colorMode="light"><MemoryRouter>{node}</MemoryRouter></EuiProvider>)
const office = { role: 'office', policy_roles: { stock_adjustment_roles: 'admins' } }
const admin = { role: 'admin', policy_roles: { stock_adjustment_roles: 'admins' } }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })

const pit = (fields = {}) => ({
  id: 3, code: 'NOC20', name: 'Nocciolino sacco 20 kg', kind: 'nocciolino', unit_weight_kg: '20.000', is_active: true,
  classification: 'by_product', classification_note: 'Scheda tecnica', classified_by: 'e2e.admin', classified_at: null,
  stock_units: 50, stock_kg: '1000.00', in_use: true, ...fields,
})
const quote = { product_id: 3, date: '2026-11-25', price_list: { id: 4, name: 'Listino', valid_from: '2026-07-01' }, item_id: 9,
  item_code: 'NOC20', unit_price: '4.0000', member_price: false, vat_rate: '22.00', vat_included: true, units: 10, amount: '40.00',
  vat_amount: '7.21', amount_gross: '40.00', kg: '200.00' }
const sale = (fields = {}) => ({
  id: 21, campaign: { id: 1, label: '2026/27' }, sold_on: '2026-11-25', customer_id: null, customer: null, method: 'cash', amount: '40.00',
  vat_included: true, prices_include_vat: true, vat_total: '7.21', reference: '', notes: '', fiscal_document_id: null, fiscal_document: null,
  has_document: false, document_certifies: false, document_pending_reason: 'Da emettere a fine giornata', voided_at: null, voided_by: null,
  void_reason: '', created_by: 'e2e.office', created_at: '2026-11-25T10:00:00+01:00', units: 10, kg: '200.00',
  lines: [{ id: 1, product_id: 3, product_code: 'NOC20', product_name: 'Nocciolino', units: 10, kg: '200.00', unit_price: '4.0000',
    amount: '40.00', vat_rate: '22.00', vat_included: true, vat_amount: '7.21', amount_gross: '40.00', price_list_item_id: 9 }],
  ...fields,
})

// a fetch that answers by "METHOD path" (regex) or path prefix; `writes` collects the writes
function server(routes) {
  const writes = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path, body: init.body ? JSON.parse(init.body) : null, headers: init.headers })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? path.startsWith(pattern) : pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer({ method, path, init }) : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, writes }
}

afterEach(() => {
  toasts.length = 0
  vi.unstubAllGlobals()
})

describe('by-product helpers', () => {
  it('count bags and kg on decimal strings, never with floats', () => {
    expect(parseUnits('10')).toBe(10)
    expect(parseUnits('0')).toBeNull()
    expect(parseUnits('2.5')).toBeNull()
    expect(parseUnits('-1')).toBeNull()
    expect(parseWeight('20,5')).toBe('20.5')
    expect(parseWeight('20.0001')).toBeNull()
    expect(parseWeight('0')).toBeNull()
    expect(kgOf(10, '20.000')).toBe('200.00')
    expect(kgOf(3, '0.333')).toBe('1.00') // 0.999 kg, HALF_UP at the cent
    expect(kgOf(1, '0.005')).toBe('0.01')
    expect(kgOf(7, 'abc')).toBeNull()
    expect(sumAmounts(['0.10', '0.20'])).toBe('0.30')
    expect(signedUnits({ direction: -1, units: 10 })).toBe('−10')
  })
})

describe('SaleFlyout', { timeout: 20_000 }, () => {
  const routes = (saleAnswer, extra = []) => [
    ['/admin-policy/credits/', { payment_document_policy: 'require' }],
    ['/byproducts/price/', quote],
    [/^POST \/byproducts\/sales\/$/, saleAnswer],
    ...extra,
  ]
  const open = async (products = [pit()]) => {
    const onSaved = vi.fn()
    wrap(<SaleFlyout products={products} onClose={vi.fn()} onSaved={onSaved} />)
    fireEvent.change(screen.getByTestId('byprod-sale-units'), { target: { value: '10' } })
    expect(await screen.findByTestId('byprod-sale-total')).toHaveTextContent('40,00')
    return onSaved
  }

  it('shows the price of the list with its VAT and records the sale with the reason of the document', async () => {
    const { writes } = server(routes([sale({ warnings: [{ code: 'SALE_WITHOUT_DOCUMENT', severity: 'warning' }] }), 201]))
    const onSaved = await open()
    expect(screen.getByTestId('byprod-sale-price')).toHaveTextContent('IVA 22% inclusa')
    fireEvent.click(screen.getByLabelText('Documento da emettere'))
    fireEvent.change(screen.getByTestId('payment-document-pending-reason'), { target: { value: 'Da emettere a fine giornata' } })
    fireEvent.click(screen.getByTestId('byprod-sale-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    const [{ body, headers }] = writes
    expect(body).toMatchObject({ lines: [{ product_id: 3, units: 10 }], method: 'cash', document_pending_reason: 'Da emettere a fine giornata' })
    expect(body.customer_id).toBeUndefined() // a passer-by
    expect(headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(toasts.at(-1)).toMatchObject({ color: 'warning' })
  })

  it('never sends without a document under require, and the invoice needs a customer', async () => {
    const { writes } = server(routes([sale(), 201]))
    await open()
    fireEvent.click(screen.getByTestId('byprod-sale-save'))
    expect(await screen.findByTestId('payment-document-required-error')).toBeInTheDocument()
    expect(screen.getByLabelText('Fattura')).toBeDisabled()
    expect(screen.getByTestId('byprod-document-invoice-help')).toHaveTextContent('cliente')
    fireEvent.click(screen.getByLabelText('Documento commerciale'))
    fireEvent.click(screen.getByTestId('byprod-sale-save'))
    expect(await screen.findByTestId('payment-document-required-error')).toHaveTextContent('numero')
    expect(writes).toEqual([])
  })

  it('shows the cash limit refusal on its own', async () => {
    server(routes([{ detail: 'Contanti', code: 'cash_limit', limit: '5000.00', amount: '5000.00' }, 400]))
    await open()
    fireEvent.click(screen.getByLabelText('Documento commerciale'))
    fireEvent.change(screen.getByTestId('payment-document-number'), { target: { value: '0012-0034' } })
    fireEvent.click(screen.getByTestId('byprod-sale-save'))
    expect(await screen.findByTestId('byprod-cash-limit-error')).toHaveTextContent('5000,00')
  })

  it('asks to confirm an article not verified and resends with the acknowledgement', async () => {
    let calls = 0
    const { writes } = server(routes(() => {
      calls += 1
      return calls === 1
        ? [{ detail: 'Conferma', code: 'confirmation_required', warnings: [{ code: 'byproduct_unverified', severity: 'warning', product_id: 3 }] }, 409]
        : [sale({ warnings: [] }), 201]
    }))
    await open([pit({ classification: 'unverified' })])
    expect(screen.getByTestId('byprod-unverified-callout')).toHaveTextContent('184-bis')
    fireEvent.click(screen.getByLabelText('Documento commerciale'))
    fireEvent.change(screen.getByTestId('payment-document-number'), { target: { value: '0012-0035' } })
    fireEvent.click(screen.getByTestId('byprod-sale-save'))
    expect(await screen.findByTestId('byprod-sale-confirm-callout')).toHaveTextContent('NOC20 non è ancora verificato')
    expect(screen.getByTestId('byprod-sale-save')).toBeDisabled()
    fireEvent.click(screen.getByTestId('byprod-sale-confirm'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body).toMatchObject({ acknowledge: ['byproduct_unverified'], fiscal_document: { kind: 'commercial', number: '0012-0035' } })
    expect(writes[0].headers['Idempotency-Key']).not.toBe(writes[1].headers['Idempotency-Key'])
  })

  it('a missing price is an error, not a total', async () => {
    server(routes([sale(), 201], []).map((route) => (route[0] === '/byproducts/price/'
      ? ['/byproducts/price/', [{ detail: 'Nessun prezzo', code: 'price_missing' }, 400]] : route)))
    wrap(<SaleFlyout products={[pit()]} onClose={vi.fn()} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('byprod-sale-price-error')).toHaveTextContent('Nessun prezzo di listino')
    expect(screen.queryByTestId('byprod-sale-total')).toBeNull()
  })
})

describe('MovementModal', () => {
  it('records a production, and an adjustment only with a reason', async () => {
    const { writes } = server([[/^POST \/byproducts\/3\/movements\/$/, [{ id: 5, kind: 'production', units: 50 }, 201]]])
    const onSaved = vi.fn()
    const { unmount } = wrap(<MovementModal product={pit()} kind="production" canAdjust onClose={vi.fn()} onSaved={onSaved} />)
    fireEvent.change(screen.getByTestId('byprod-movement-units'), { target: { value: '50' } })
    expect(screen.getByText('1000 kg')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('byprod-movement-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(writes[0].body).toEqual({ kind: 'production', units: 50 })
    unmount()

    wrap(<MovementModal product={pit()} kind="adjustment_out" canAdjust onClose={vi.fn()} onSaved={vi.fn()} />)
    fireEvent.change(screen.getByTestId('byprod-movement-units'), { target: { value: '2' } })
    expect(screen.getByTestId('byprod-movement-save')).toBeDisabled()
    fireEvent.change(screen.getByTestId('byprod-movement-reason'), { target: { value: 'Sacchi rotti in magazzino' } })
    fireEvent.click(screen.getByTestId('byprod-movement-save'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body).toEqual({ kind: 'adjustment_out', units: 2, reason: 'Sacchi rotti in magazzino' })
  })

  it('retries the same movement with its key, and any changed field is a new key', async () => {
    // security review, BASSO 5: a key kept after a change made the server answer the new movement
    // with the stored answer of the previous one (Idempotent-Replayed), and nothing was recorded
    let calls = 0
    const { writes } = server([[/^POST \/byproducts\/3\/movements\/$/, () => {
      calls += 1
      if (calls < 6) throw new TypeError('Failed to fetch') // no answer: the outcome is unknown
      return [{ id: 5, kind: 'adjustment_out', units: 3 }, 201]
    }]])
    const onSaved = vi.fn()
    wrap(<MovementModal product={pit()} kind="adjustment_in" canAdjust onClose={vi.fn()} onSaved={onSaved} />)
    const attempt = async (count) => {
      fireEvent.click(screen.getByTestId('byprod-movement-save'))
      await waitFor(() => expect(writes).toHaveLength(count))
      await waitFor(() => expect(screen.getByTestId('byprod-movement-save')).not.toBeDisabled())
    }
    fireEvent.change(screen.getByTestId('byprod-movement-units'), { target: { value: '2' } })
    fireEvent.change(screen.getByTestId('byprod-movement-reason'), { target: { value: 'Sacchi ritrovati in magazzino' } })
    await attempt(1)
    expect(screen.getByTestId('byprod-movement-error')).toBeInTheDocument()
    await attempt(2) // the same body: the same key
    fireEvent.change(screen.getByTestId('byprod-movement-kind'), { target: { value: 'adjustment_out' } })
    await attempt(3)
    fireEvent.change(screen.getByTestId('byprod-movement-date'), { target: { value: '2020-01-15' } })
    await attempt(4)
    fireEvent.change(screen.getByTestId('byprod-movement-reason'), { target: { value: 'Sacchi rotti in magazzino' } })
    await attempt(5)
    fireEvent.change(screen.getByTestId('byprod-movement-units'), { target: { value: '3' } })
    fireEvent.click(screen.getByTestId('byprod-movement-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const keys = writes.map((write) => write.headers['Idempotency-Key'])
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/)
    expect(keys[1]).toBe(keys[0])
    expect(new Set(keys).size).toBe(5) // a new key after each change of kind, day, reason and bags
    expect(writes[5].body).toEqual({ kind: 'adjustment_out', units: 3, occurred_at: '2020-01-15', reason: 'Sacchi rotti in magazzino' })
  })

  it('offers only the production without stock.adjust', () => {
    server([])
    wrap(<MovementModal product={pit()} kind="adjustment_out" canAdjust={false} onClose={vi.fn()} onSaved={vi.fn()} />)
    const options = [...screen.getByTestId('byprod-movement-kind').querySelectorAll('option')].map((option) => option.value)
    expect(options).toEqual(['production'])
  })
})

describe('ByProductsPage', { timeout: 20_000 }, () => {
  const routes = (products = [pit()]) => [
    [/^GET \/byproducts\/$/, products],
    [/^GET \/byproducts\/3\/movements\//, { count: 1, page: 1, page_size: 25, results: [
      { id: 7, product_id: 3, kind: 'production', direction: 1, units: 50, signed_units: 50, kg: '1000.00', occurred_at: '2026-11-25T09:00:00+01:00',
        reason: '', sale_id: null, reverses_id: null, reversed_by_id: null, reversible: true, created_by: 'e2e.office', created_at: '2026-11-25T09:00:00+01:00' },
    ] }],
    [/^GET \/byproducts\/sales\//, { count: 1, page: 1, page_size: 25, results: [sale()] }],
    [/^GET \/byproducts\/report\//, { date_from: '2026-07-01', date_to: '2026-11-25', group: 'month', kind: 'nocciolino',
      rows: [{ period: '2026-11', product_id: 3, code: 'NOC20', name: 'Nocciolino', sales_count: 1, units: 10, kg: '200.00', amount_gross: '40.00' }],
      totals: { units: 10, kg: '200.00', amount_gross: '40.00', sales_count: 1 } }],
  ]

  it('shows the stock of each article and its movements; the office produces but does not adjust', async () => {
    server(routes())
    wrap(<ByProductsPage user={office} />)
    expect(await screen.findByTestId('byprod-stock-NOC20')).toHaveTextContent('50 sacchi')
    expect(screen.getByTestId('byprod-stock-kg-NOC20')).toHaveTextContent('1000 kg')
    expect(await screen.findByTestId('byprod-movement-row-7')).toHaveTextContent('+50')
    expect(screen.getByTestId('byprod-production')).toBeInTheDocument()
    expect(screen.queryByTestId('byprod-adjust')).toBeNull()
    expect(screen.queryByTestId('byprod-reverse')).toBeNull()
    expect(screen.queryByTestId('byprod-unverified-callout')).toBeNull()
  })

  it('warns while an active article is not verified, and the admin reverses a movement', async () => {
    const { writes } = server([[/^POST \/byproducts\/movements\/7\/reverse\/$/, [{ id: 8 }, 201]], ...routes([pit({ classification: 'unverified' })])])
    wrap(<ByProductsPage user={admin} />)
    expect(await screen.findByTestId('byprod-unverified-callout')).toHaveTextContent('NOC20')
    fireEvent.click(await screen.findByTestId('byprod-reverse'))
    fireEvent.change(screen.getByTestId('byprod-reverse-reason'), { target: { value: 'Produzione registrata due volte' } })
    fireEvent.click(screen.getByTestId('byprod-reverse-confirm'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/byproducts/movements/7/reverse/', body: { reason: 'Produzione registrata due volte' } })
  })

  it('lists the sales with the document to be issued; voiding is for the admins', async () => {
    server(routes())
    const { unmount } = wrap(<ByProductsPage user={office} />)
    fireEvent.click(await screen.findByTestId('byprod-tab-sales'))
    const row = await screen.findByTestId('byprod-sale-row-21')
    expect(row).toHaveTextContent('Cliente di passaggio')
    expect(row).toHaveTextContent('40,00')
    expect(within(row).getByTestId('byprod-sale-document-pending')).toBeInTheDocument()
    expect(within(row).getByTestId('byprod-sale-link-document')).toBeInTheDocument()
    expect(within(row).queryByTestId('byprod-sale-void')).toBeNull()
    unmount()
    wrap(<ByProductsPage user={admin} />)
    fireEvent.click(await screen.findByTestId('byprod-tab-sales'))
    expect(within(await screen.findByTestId('byprod-sale-row-21')).getByTestId('byprod-sale-void')).toBeInTheDocument()
  })

  it('the articles are edited by the admins only, and the summary gives the kg sold', async () => {
    server(routes())
    const { unmount } = wrap(<ByProductsPage user={office} />)
    fireEvent.click(await screen.findByTestId('byprod-tab-products'))
    expect(await screen.findByTestId('byprod-product-row-NOC20')).toHaveTextContent('Sottoprodotto verificato')
    expect(screen.queryByTestId('byprod-product-new')).toBeNull()
    fireEvent.click(screen.getByTestId('byprod-tab-report'))
    expect(await screen.findByTestId('byprod-report-total')).toHaveTextContent('10 sacchi, 200 kg')
    unmount()
    wrap(<ByProductsPage user={admin} />)
    fireEvent.click(await screen.findByTestId('byprod-tab-products'))
    fireEvent.click(await screen.findByTestId('byprod-product-edit'))
    const flyout = await screen.findByTestId('byprod-product-flyout')
    expect(within(flyout).getByTestId('byprod-product-scope-note')).toHaveTextContent('acque di vegetazione')
    expect(within(flyout).getByTestId('byprod-product-weight')).toBeDisabled() // in use
    fireEvent.change(within(flyout).getByTestId('byprod-classify'), { target: { value: 'waste' } })
    expect(within(flyout).getByTestId('byprod-product-save')).toBeDisabled() // the note is required
  })

  it('a failed load is an error with a retry, never an empty page', async () => {
    server([[/^GET \/byproducts\/$/, [{ detail: 'boom' }, 500]]])
    wrap(<ByProductsPage user={office} />)
    expect(await screen.findByTestId('byprod-load-error')).toBeInTheDocument()
    expect(screen.queryByTestId('byprod-stock-empty')).toBeNull()
  })
})

describe('ProductFlyout', { timeout: 20_000 }, () => {
  it('explains why an "other" article cannot be sansa or vegetation water', async () => {
    const { writes } = server([[/^POST \/byproducts\/$/, [{ detail: 'Sansa', code: 'kind_not_solid_byproduct', field: 'name' }, 400]]])
    const onSaved = vi.fn()
    wrap(<ProductFlyout product={null} onClose={vi.fn()} onSaved={onSaved} />)
    fireEvent.change(screen.getByTestId('byprod-product-code'), { target: { value: 'san1' } })
    fireEvent.change(screen.getByTestId('byprod-product-name'), { target: { value: 'Sansa vergine' } })
    fireEvent.change(screen.getByTestId('byprod-product-kind'), { target: { value: 'other' } })
    fireEvent.click(screen.getByTestId('byprod-product-save'))
    const error = await screen.findByTestId('byprod-product-error')
    expect(error).toHaveTextContent('hanno i loro codici SIAN (G*/TG*)')
    expect(writes[0].body).toMatchObject({ code: 'SAN1', name: 'Sansa vergine', kind: 'other' })
    expect(onSaved).not.toHaveBeenCalled()
  })
})

describe('ByProductsPolicyPanel', () => {
  it('saves the policy of the articles not verified; read-only for the office', async () => {
    const { writes } = server([
      [/^GET \/admin-policy\/byproducts\/$/, { byproduct_unverified_sale: 'confirm', updated_at: null, updated_by_username: null }],
      [/^PATCH \/admin-policy\/byproducts\/$/, { byproduct_unverified_sale: 'block', updated_at: '2026-11-25T10:00:00+01:00', updated_by_username: 'e2e.admin' }],
    ])
    const onSaved = vi.fn()
    const { unmount } = wrap(<ByProductsPolicyPanel user={admin} onSaved={onSaved} />)
    await screen.findByTestId('policy-byprod-panel')
    expect(screen.getByTestId('policy-byprod-save')).toBeDisabled()
    fireEvent.click(screen.getByLabelText('Blocco'))
    fireEvent.click(screen.getByTestId('policy-byprod-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(writes).toEqual([expect.objectContaining({ method: 'PATCH', body: { byproduct_unverified_sale: 'block' } })])
    expect(screen.getByTestId('policy-byprod-saved')).toBeInTheDocument()
    unmount()
    wrap(<ByProductsPolicyPanel user={office} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-byprod-read-only')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-byprod-save')).toBeNull()
  })
})

describe('PriceListPage, the by-product kind', { timeout: 20_000 }, () => {
  it('chooses the article, forces the piece and requires the item its own VAT rate', async () => {
    const detail = {
      id: 4, name: 'Listino 2026', valid_from: '2026-07-01', notes: '', molenda_mode: '', molenda_percent: null, oil_value_per_kg: null,
      in_use: false, is_current: true, default_vat_rate: '4.00', prices_include_vat: true, items: [],
    }
    const { writes } = server([
      [/^GET \/byproducts\/$/, [pit()]],
      [/^GET \/price-lists\/$/, [{ ...detail, items: undefined }]],
      [/^GET \/price-lists\/4\/$/, detail],
      [/^POST \/price-lists\/4\/items\/$/, [{ id: 9, kind: 'by_product', code: 'NOC20', by_product: 3 }, 201]],
    ])
    render(<EuiProvider colorMode="light"><PriceListPage user={admin} /></EuiProvider>)
    fireEvent.click(await screen.findByTestId('price-item-new'))
    const flyout = await screen.findByTestId('price-item-flyout')
    fireEvent.change(within(flyout).getByTestId('price-item-kind'), { target: { value: 'by_product' } })
    const product = within(flyout).getByTestId('price-item-byproduct')
    await waitFor(() => expect(product.querySelectorAll('option').length).toBeGreaterThan(0))
    expect(within(flyout).getByTestId('price-item-unit')).toHaveValue('piece')
    expect(within(flyout).queryByTestId('price-item-auto')).toBeNull()
    fireEvent.change(within(flyout).getByTestId('price-item-code'), { target: { value: 'NOC20' } })
    fireEvent.change(within(flyout).getByTestId('price-item-name'), { target: { value: 'Nocciolino sacco 20 kg' } })
    fireEvent.change(within(flyout).getByTestId('price-item-price-member'), { target: { value: '3.5' } })
    fireEvent.change(within(flyout).getByTestId('price-item-price-non-member'), { target: { value: '4' } })
    fireEvent.change(product, { target: { value: '3' } })
    expect(within(flyout).getByTestId('price-item-save')).toBeDisabled() // no VAT rate yet
    expect(flyout).toHaveTextContent("l'aliquota di default è quella dell'olio")
    fireEvent.change(within(flyout).getByTestId('price-item-vat-rate'), { target: { value: '22' } })
    fireEvent.click(within(flyout).getByTestId('price-item-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ kind: 'by_product', unit: 'piece', vat_rate: '22.00', by_product: 3, auto_apply: false })
  })
})
