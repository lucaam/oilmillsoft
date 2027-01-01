import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import UiProvider from '../../../ui/UiProvider'
import { afterEach, describe, expect, it, vi } from 'vitest'

// the price list (another area) still toasts through the notification context
vi.mock('../../../notifications/NotificationProvider', async () => {
  const { addToast } = await import('../../../test/toasts')
  return { useNotificationContext: () => ({ addToast }) }
})
// the customer picker searches the API: a button that picks customer 22 stands for it
vi.mock('../../../ui/CustomerPicker', () => ({
  default: ({ onChange, 'data-test-subj': subj, wrapperProps }) => (
    <button type="button" data-test-subj={subj ?? wrapperProps?.['data-test-subj']} onClick={() => onChange(22)}>pick</button>
  ),
}))

import ByProductsPage from '../../../pages/ByProductsPage'
import PriceListPage from '../../../pages/PriceListPage'
import ByProductsPolicyPanel from '../ByProductsPolicyPanel'
import MovementModal from '../MovementModal'
import ProductFlyout from '../ProductFlyout'
import SaleFlyout from '../SaleFlyout'
import { errorText, kgOf, parseUnits, parseWeight, signedUnits } from '../byproductsApi'
import { ApiError } from '../../../lib/api'
import i18n from '../../../i18n'
import { findToast } from '../../../test/toasts'
import { renderUi } from '../../../test/renderUi'

// The by-products page with its tabs, the sale with its document and confirmations, the
// movements, the policy panel and the by-product kind of the price list.
const wrap = (node) => renderUi(node)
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
    expect(signedUnits({ direction: -1, units: 10 })).toBe('−10')
  })

  it('names a refused date without calling it future: a future date has its own code', async () => {
    const refused = (code) => errorText(new ApiError('', 400, { code }), 'byproducts.errors.invalid_date')
    expect(refused('invalid_date')).toBe('Data non valida.')
    expect(refused('date_in_future')).toBe('La data non può essere futura.')
    await i18n.changeLanguage('en')
    try {
      expect(refused('invalid_date')).toBe('Invalid date.')
    } finally {
      await i18n.changeLanguage('it')
    }
  })
})

describe('SaleFlyout', () => {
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
    expect(await findToast('Vendita di 40,00')).toHaveAttribute('data-toast-color', 'yellow')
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
    expect(screen.getByTestId('byprod-unverified-callout')).toHaveTextContent('verifica che sia un sottoprodotto')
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
    // a key kept after a change made the server answer the new movement with the stored answer
    // of the previous one (Idempotent-Replayed), and nothing was recorded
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

describe('ByProductsPage', () => {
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

describe('ProductFlyout', () => {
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

describe('PriceListPage, the by-product kind', () => {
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
    render(<UiProvider env="test"><PriceListPage user={admin} /></UiProvider>)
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
    expect(flyout).toHaveTextContent("l'aliquota predefinita è quella dell'olio")
    fireEvent.change(within(flyout).getByTestId('price-item-vat-rate'), { target: { value: '22' } })
    fireEvent.click(within(flyout).getByTestId('price-item-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ kind: 'by_product', unit: 'piece', vat_rate: '22.00', by_product: 3, auto_apply: false })
  })
})

// A fetch whose answer waits for release(): what the page does while a write is pending.
function deferred() {
  let release
  const promise = new Promise((resolve) => { release = resolve })
  return { promise, release }
}

describe('the stock tab', () => {
  const movementsPage = { count: 0, page: 1, page_size: 25, results: [] }

  it('says so when there are no articles', async () => {
    server([[/^GET \/byproducts\/$/, []]])
    wrap(<ByProductsPage user={office} />)
    expect(await screen.findByTestId('byprod-stock-empty')).toHaveTextContent('Nessun articolo')
    expect(screen.queryByTestId('byprod-load-error')).toBeNull()
  })

  it('a failed load of the movements is an error with a retry, not an empty list', async () => {
    let calls = 0
    server([
      [/^GET \/byproducts\/$/, [pit()]],
      [/^GET \/byproducts\/3\/movements\//, () => {
        calls += 1
        return calls === 1 ? [{ detail: 'boom' }, 500] : movementsPage
      }],
    ])
    wrap(<ByProductsPage user={office} />)
    expect(await screen.findByTestId('byprod-movements-error')).toHaveTextContent('boom')
    expect(screen.queryByText('Nessun movimento per questo articolo.')).toBeNull()
    fireEvent.click(screen.getByTestId('byprod-movements-retry'))
    expect(await screen.findByText('Nessun movimento per questo articolo.')).toBeInTheDocument()
    expect(calls).toBe(2)
  })

  it('asks the movements of the article chosen, from the first page', async () => {
    const { fetchMock } = server([
      [/^GET \/byproducts\/$/, [pit(), pit({ id: 4, code: 'NOC10', name: 'Nocciolino sacco 10 kg' })]],
      [/^GET \/byproducts\/\d+\/movements\//, movementsPage],
    ])
    wrap(<ByProductsPage user={office} />)
    await screen.findByTestId('byprod-stock-NOC10')
    fireEvent.change(screen.getByTestId('byprod-movements-product'), { target: { value: '4' } })
    await waitFor(() => expect(fetchMock.mock.calls.map(([url]) => String(url).replace(/^.*\/api\/v1/, '')))
      .toContain('/byproducts/4/movements/?page=1&page_size=25'))
  })

  it('records a production from the card and says so', async () => {
    const { writes } = server([
      [/^GET \/byproducts\/$/, [pit()]],
      [/^GET \/byproducts\/3\/movements\//, movementsPage],
      [/^POST \/byproducts\/3\/movements\/$/, [{ id: 9, kind: 'production', units: 5 }, 201]],
    ])
    wrap(<ByProductsPage user={office} />)
    fireEvent.click(await screen.findByTestId('byprod-production'))
    const modal = await screen.findByTestId('byprod-movement-modal')
    fireEvent.change(within(modal).getByTestId('byprod-movement-units'), { target: { value: '5' } })
    fireEvent.click(within(modal).getByTestId('byprod-movement-save'))
    expect(await findToast('Movimento registrato.')).toHaveAttribute('data-toast-color', 'green')
    expect(writes[0].body).toEqual({ kind: 'production', units: 5 })
    await waitFor(() => expect(screen.queryByTestId('byprod-movement-modal')).toBeNull())
  })
})

describe('the movement modal', () => {
  it('sends a movement once, whatever the clicks while it is pending', async () => {
    const answer = deferred()
    const { writes } = server([[/^POST \/byproducts\/3\/movements\/$/, () => answer.promise]])
    const onSaved = vi.fn()
    wrap(<MovementModal product={pit()} kind="production" onClose={vi.fn()} onSaved={onSaved} />)
    fireEvent.change(screen.getByTestId('byprod-movement-units'), { target: { value: '4' } })
    fireEvent.click(screen.getByTestId('byprod-movement-save'))
    fireEvent.click(screen.getByTestId('byprod-movement-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    answer.release([{ id: 5, kind: 'production', units: 4 }, 201])
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(writes).toHaveLength(1)
  })

  it('shows a refusal of the server and stays open', async () => {
    server([[/^POST \/byproducts\/3\/movements\/$/, [{ detail: 'x', code: 'stock_negative', available_units: 3 }, 409]]])
    const onSaved = vi.fn()
    wrap(<MovementModal product={pit()} kind="adjustment_out" canAdjust onClose={vi.fn()} onSaved={onSaved} />)
    fireEvent.change(screen.getByTestId('byprod-movement-units'), { target: { value: '9' } })
    fireEvent.change(screen.getByTestId('byprod-movement-reason'), { target: { value: 'Sacchi rotti in magazzino' } })
    fireEvent.click(screen.getByTestId('byprod-movement-save'))
    expect(await screen.findByTestId('byprod-movement-error')).toHaveTextContent('Giacenza insufficiente: disponibili 3 sacchi.')
    expect(onSaved).not.toHaveBeenCalled()
    expect(screen.getByTestId('byprod-movement-modal')).toBeInTheDocument()
  })
})

describe('the sales tab', () => {
  const routes = (sales = [sale()]) => [
    [/^GET \/byproducts\/$/, [pit()]],
    [/^GET \/byproducts\/sales\//, { count: sales.length, page: 1, page_size: 25, results: sales }],
  ]

  it('asks the sales without a document when the filter is on', async () => {
    const { fetchMock } = server(routes())
    wrap(<ByProductsPage user={office} />)
    fireEvent.click(await screen.findByTestId('byprod-tab-sales'))
    await screen.findByTestId('byprod-sale-row-21')
    fireEvent.click(screen.getByTestId('byprod-sales-without-document'))
    await waitFor(() => expect(fetchMock.mock.calls.map(([url]) => String(url).replace(/^.*\/api\/v1/, '')))
      .toContain('/byproducts/sales/?without_document=true&page=1&page_size=25'))
  })

  it('a failed load of the sales is an error with a retry', async () => {
    let calls = 0
    server([
      [/^GET \/byproducts\/$/, [pit()]],
      [/^GET \/byproducts\/sales\//, () => {
        calls += 1
        return calls === 1 ? [{ detail: 'boom' }, 500] : { count: 0, page: 1, page_size: 25, results: [] }
      }],
    ])
    wrap(<ByProductsPage user={office} />)
    fireEvent.click(await screen.findByTestId('byprod-tab-sales'))
    expect(await screen.findByTestId('byprod-sales-error')).toHaveTextContent('boom')
    fireEvent.click(screen.getByTestId('byprod-sales-retry'))
    expect(await screen.findByText('Nessuna vendita.')).toBeInTheDocument()
  })

  it('the admin voids a sale with its reason, once', async () => {
    const { writes } = server([[/^POST \/byproducts\/sales\/21\/void\/$/, sale({ voided_at: '2026-11-25T11:00:00+01:00' })], ...routes()])
    wrap(<ByProductsPage user={admin} />)
    fireEvent.click(await screen.findByTestId('byprod-tab-sales'))
    fireEvent.click(within(await screen.findByTestId('byprod-sale-row-21')).getByTestId('byprod-sale-void'))
    const modal = await screen.findByTestId('byprod-void-modal')
    fireEvent.change(within(modal).getByTestId('byprod-void-reason'), { target: { value: 'no' } })
    fireEvent.click(within(modal).getByTestId('byprod-void-confirm'))
    expect(writes).toEqual([]) // three characters at least
    fireEvent.change(within(modal).getByTestId('byprod-void-reason'), { target: { value: 'Venduto per errore' } })
    fireEvent.click(within(modal).getByTestId('byprod-void-confirm'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/byproducts/sales/21/void/', body: { reason: 'Venduto per errore' } })
    expect(writes[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(await findToast('Vendita stornata.')).toHaveAttribute('data-toast-color', 'green')
    await waitFor(() => expect(screen.queryByTestId('byprod-void-modal')).toBeNull())
  })

  it('a refused void stays in the modal with its reason', async () => {
    server([[/^POST \/byproducts\/sales\/21\/void\/$/, [{ detail: 'x', code: 'sale_voided' }, 409]], ...routes()])
    wrap(<ByProductsPage user={admin} />)
    fireEvent.click(await screen.findByTestId('byprod-tab-sales'))
    fireEvent.click(within(await screen.findByTestId('byprod-sale-row-21')).getByTestId('byprod-sale-void'))
    const modal = await screen.findByTestId('byprod-void-modal')
    fireEvent.change(within(modal).getByTestId('byprod-void-reason'), { target: { value: 'Venduto per errore' } })
    fireEvent.click(within(modal).getByTestId('byprod-void-confirm'))
    expect(await within(modal).findByTestId('byprod-void-error')).toHaveTextContent('La vendita è stornata.')
  })

  it('links the document of a sale later, never as "to be issued"', async () => {
    const { writes } = server([[/^POST \/byproducts\/sales\/21\/fiscal-document\/$/, sale({ has_document: true })], ...routes()])
    wrap(<ByProductsPage user={office} />)
    fireEvent.click(await screen.findByTestId('byprod-tab-sales'))
    fireEvent.click(within(await screen.findByTestId('byprod-sale-row-21')).getByTestId('byprod-sale-link-document'))
    const flyout = await screen.findByTestId('byprod-sale-document-flyout')
    expect(within(flyout).queryByTestId('payment-document-mode-pending')).toBeNull()
    fireEvent.click(within(flyout).getByTestId('byprod-sale-document-save'))
    expect(await within(flyout).findByTestId('byprod-sale-document-error')).toHaveTextContent('Indica il documento fiscale')
    expect(writes).toEqual([])
    fireEvent.click(within(flyout).getByLabelText('Documento commerciale'))
    fireEvent.change(within(flyout).getByTestId('payment-document-number'), { target: { value: '0012-0050' } })
    fireEvent.change(within(flyout).getByTestId('payment-document-rt'), { target: { value: '99MEX123' } })
    fireEvent.change(within(flyout).getByTestId('payment-document-amount'), { target: { value: '40,00' } })
    fireEvent.click(within(flyout).getByTestId('byprod-sale-document-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ fiscal_document: { kind: 'commercial', number: '0012-0050', issued_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      rt_serial: '99MEX123', amount: '40.00' } })
    expect(await findToast('Documento collegato.')).toHaveAttribute('data-toast-color', 'green')
  })
})

describe('the sale of a customer', () => {
  it('prices the sale for the customer and sends the customer with the invoice', async () => {
    const { fetchMock, writes } = server([
      ['/admin-policy/credits/', { payment_document_policy: 'require' }],
      ['/byproducts/price/', { ...quote, member_price: true }],
      [/^POST \/byproducts\/sales\/$/, [sale({ customer_id: 22, warnings: [] }), 201]],
    ])
    wrap(<SaleFlyout products={[pit()]} onClose={vi.fn()} onSaved={vi.fn()} />)
    fireEvent.click(screen.getByTestId('byprod-sale-customer'))
    fireEvent.change(screen.getByTestId('byprod-sale-units'), { target: { value: '10' } })
    await waitFor(() => expect(fetchMock.mock.calls.map(([url]) => String(url)).some((url) => /\/byproducts\/price\/\?.*customer_id=22/.test(url)
      && /units=10/.test(url) && /product_id=3/.test(url))).toBe(true))
    expect(await screen.findByTestId('byprod-sale-price')).toHaveTextContent('prezzo soci')
    expect(screen.getByLabelText('Fattura')).not.toBeDisabled()
    fireEvent.click(screen.getByLabelText('Fattura'))
    fireEvent.change(screen.getByTestId('payment-document-number'), { target: { value: 'FT 12' } })
    fireEvent.change(screen.getByTestId('byprod-sale-method'), { target: { value: 'bank_transfer' } })
    fireEvent.change(screen.getByTestId('byprod-sale-reference'), { target: { value: 'CRO 123' } })
    fireEvent.click(screen.getByTestId('byprod-sale-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({
      lines: [{ product_id: 3, units: 10 }], method: 'bank_transfer', sold_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), customer_id: 22,
      reference: 'CRO 123', fiscal_document: { kind: 'invoice', number: 'FT 12', issued_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
    })
  })

  it('a split cash suspect needs a note before the confirmation goes', async () => {
    let calls = 0
    const { writes } = server([
      ['/admin-policy/credits/', { payment_document_policy: 'warn' }],
      ['/byproducts/price/', quote],
      [/^POST \/byproducts\/sales\/$/, () => {
        calls += 1
        return calls === 1
          ? [{ detail: 'Conferma', code: 'confirmation_required', warnings: [{ code: 'cash_split_suspect', total: '4500.00', limit: '5000.00', window_days: 7,
            window_from: '2026-11-13', window_to: '2026-11-27' }] }, 409]
          : [sale({ warnings: [] }), 201]
      }],
    ])
    wrap(<SaleFlyout products={[pit()]} onClose={vi.fn()} onSaved={vi.fn()} />)
    fireEvent.change(screen.getByTestId('byprod-sale-units'), { target: { value: '10' } })
    await screen.findByTestId('byprod-sale-total')
    await waitFor(() => expect(fetchCount(/\/admin-policy\/credits\//)).toBe(1))
    fireEvent.click(screen.getByTestId('byprod-sale-save')) // the policy warn: no document needed
    const callout = await screen.findByTestId('byprod-sale-confirm-callout')
    expect(callout).toHaveTextContent('I contanti dello stesso cliente dal 13/11/26 al 27/11/26 raggiungono la soglia (4500,00')
    fireEvent.click(within(callout).getByTestId('byprod-sale-confirm'))
    expect(await screen.findByTestId('byprod-sale-error')).toHaveTextContent('Per confermare scrivi una nota.')
    expect(writes).toHaveLength(1)
    fireEvent.change(screen.getByTestId('byprod-sale-notes'), { target: { value: 'Due vendite nella stessa settimana' } })
    fireEvent.click(within(screen.getByTestId('byprod-sale-confirm-callout')).getByTestId('byprod-sale-confirm'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body).toMatchObject({ acknowledge: ['cash_split_suspect'], notes: 'Due vendite nella stessa settimana' })
    expect(writes[1].body.fiscal_document).toBeUndefined()
  })
})

// the calls of the fetch stub of the last server() whose path matches
function fetchCount(pattern) {
  return globalThis.fetch.mock.calls.filter(([url]) => pattern.test(String(url))).length
}

describe('the summary tab', () => {
  it('asks the period, the grouping and the kind chosen, and shows the rows', async () => {
    const report = { date_from: '2026-07-01', date_to: '2026-11-25', group: 'day', kind: 'all',
      rows: [{ period: '2026-11-25', product_id: 3, code: 'NOC20', name: 'Nocciolino', sales_count: 2, units: 12, kg: '240.00', amount_gross: '48.00' }],
      totals: { units: 12, kg: '240.00', amount_gross: '48.00', sales_count: 2 } }
    const { fetchMock } = server([[/^GET \/byproducts\/$/, [pit()]], [/^GET \/byproducts\/report\//, report]])
    wrap(<ByProductsPage user={office} />)
    fireEvent.click(await screen.findByTestId('byprod-tab-report'))
    await screen.findByTestId('byprod-report-total')
    fireEvent.change(screen.getByTestId('byprod-report-group'), { target: { value: 'day' } })
    fireEvent.change(screen.getByTestId('byprod-report-kind'), { target: { value: 'all' } })
    fireEvent.change(screen.getByTestId('byprod-report-from'), { target: { value: '2026-11-01' } })
    fireEvent.change(screen.getByTestId('byprod-report-to'), { target: { value: '2026-11-25' } })
    await waitFor(() => expect(fetchMock.mock.calls.map(([url]) => String(url).replace(/^.*\/api\/v1/, '')))
      .toContain('/byproducts/report/?group=day&kind=all&date_from=2026-11-01&date_to=2026-11-25'))
    const row = await screen.findByTestId('byprod-report-row-2026-11-25-NOC20')
    expect(row).toHaveTextContent('240 kg')
    expect(row).toHaveTextContent('48,00')
    expect(screen.getByTestId('byprod-report-total')).toHaveTextContent('Dal 01/07/26 al 25/11/26: 12 sacchi, 240 kg, 48,00')
  })

  it('a failed summary is an error with a retry', async () => {
    let calls = 0
    server([[/^GET \/byproducts\/$/, [pit()]], [/^GET \/byproducts\/report\//, () => {
      calls += 1
      return [{ detail: 'boom' }, 500]
    }]])
    wrap(<ByProductsPage user={office} />)
    fireEvent.click(await screen.findByTestId('byprod-tab-report'))
    expect(await screen.findByTestId('byprod-report-error')).toHaveTextContent('boom')
    fireEvent.click(screen.getByTestId('byprod-report-retry'))
    await waitFor(() => expect(calls).toBe(2))
  })
})

describe('the article flyout', () => {
  it('sends only what changed, and nothing without a change', async () => {
    const { writes } = server([[/^PATCH \/byproducts\/3\/$/, pit({ name: 'Nocciolino sacco da 20 kg' })]])
    const onSaved = vi.fn()
    const onClose = vi.fn()
    const { unmount } = wrap(<ProductFlyout product={pit()} onClose={onClose} onSaved={onSaved} />)
    fireEvent.click(screen.getByTestId('byprod-product-save'))
    expect(onClose).toHaveBeenCalled()
    expect(writes).toEqual([])
    unmount()
    wrap(<ProductFlyout product={pit()} onClose={vi.fn()} onSaved={onSaved} />)
    fireEvent.change(screen.getByTestId('byprod-product-name'), { target: { value: 'Nocciolino sacco da 20 kg' } })
    fireEvent.change(screen.getByTestId('byprod-classify'), { target: { value: 'unverified' } })
    fireEvent.change(screen.getByTestId('byprod-classify-note'), { target: { value: 'Scheda tecnica scaduta' } })
    fireEvent.click(screen.getByTestId('byprod-product-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(writes[0]).toMatchObject({ method: 'PATCH', path: '/byproducts/3/',
      body: { name: 'Nocciolino sacco da 20 kg', classification: 'unverified', classification_note: 'Scheda tecnica scaduta' } })
    expect(Object.keys(writes[0].body)).toHaveLength(3)
    expect(await findToast('Articolo NOC20 salvato.')).toHaveAttribute('data-toast-color', 'green')
  })

  it('the admins create an article from the articles tab', async () => {
    const { writes } = server([
      [/^GET \/byproducts\/$/, [pit()]],
      [/^POST \/byproducts\/$/, [pit({ id: 5, code: 'NOC10' }), 201]],
    ])
    wrap(<ByProductsPage user={admin} />)
    fireEvent.click(await screen.findByTestId('byprod-tab-products'))
    fireEvent.click(await screen.findByTestId('byprod-product-new'))
    const flyout = await screen.findByTestId('byprod-product-flyout')
    fireEvent.change(within(flyout).getByTestId('byprod-product-code'), { target: { value: 'noc10' } })
    fireEvent.change(within(flyout).getByTestId('byprod-product-name'), { target: { value: 'Nocciolino sacco 10 kg' } })
    fireEvent.change(within(flyout).getByTestId('byprod-product-weight'), { target: { value: '10,5' } })
    fireEvent.click(within(flyout).getByTestId('byprod-product-active'))
    fireEvent.click(within(flyout).getByTestId('byprod-product-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ code: 'NOC10', name: 'Nocciolino sacco 10 kg', kind: 'nocciolino', unit_weight_kg: '10.5', is_active: false })
    await waitFor(() => expect(screen.queryByTestId('byprod-product-flyout')).toBeNull())
  })
})

describe('the policy panel of the by-products', () => {
  it('a failed load is an error with a retry; a refused save says why', async () => {
    let reads = 0
    server([
      [/^GET \/admin-policy\/byproducts\/$/, () => {
        reads += 1
        return reads === 1 ? [{ detail: 'boom' }, 500] : { byproduct_unverified_sale: 'confirm', updated_at: null, updated_by_username: null }
      }],
      [/^PATCH \/admin-policy\/byproducts\/$/, [{ detail: 'Regole non valide.', code: 'invalid_policy', errors: { byproduct_unverified_sale: 'Valore non ammesso.' } }, 400]],
    ])
    wrap(<ByProductsPolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-byprod-error')).toHaveTextContent('boom')
    fireEvent.click(screen.getByTestId('policy-byprod-retry'))
    expect(await screen.findByTestId('policy-byprod-panel')).toBeInTheDocument()
    expect(screen.getByTestId('policy-byprod-updated')).toHaveTextContent('Mai modificate.')
    fireEvent.click(screen.getByLabelText('Avviso'))
    fireEvent.click(screen.getByTestId('policy-byprod-save'))
    expect(await screen.findByTestId('policy-byprod-save-error')).toHaveTextContent('Regole non valide.')
    expect(screen.getByText('Valore non ammesso.')).toBeInTheDocument()
  })

  it('renders nothing outside the staff', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = wrap(<ByProductsPolicyPanel user={{ role: 'viewer' }} onSaved={vi.fn()} />)
    expect(container.querySelector('[data-test-subj^="policy-byprod"]')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('the server-paged lists of the by-products', () => {
  it('a page gone since the list shrank brings back the first, never an error', async () => {
    const asked = []
    server([
      [/^GET \/byproducts\/$/, [pit()]],
      [/^GET \/byproducts\/sales\//, ({ path }) => {
        const number = new URLSearchParams(path.split('?')[1]).get('page')
        asked.push(number)
        return number === '2' ? [{ detail: 'Pagina non valida.' }, 404] : { count: 30, next: '/api/v1/byproducts/sales/?page=2', previous: null, results: [sale()] }
      }],
    ])
    wrap(<ByProductsPage user={office} />)
    fireEvent.click(await screen.findByTestId('byprod-tab-sales'))
    await screen.findByTestId('byprod-sale-row-21')
    fireEvent.click(within(screen.getByTestId('byprod-sales-pages')).getByRole('button', { name: '2' }))
    await waitFor(() => expect(asked).toContain('2'))
    expect(await screen.findByTestId('byprod-sale-row-21')).toBeInTheDocument()
    expect(screen.queryByTestId('byprod-sales-error')).toBeNull()
    await waitFor(() => expect(within(screen.getByTestId('byprod-sales-pages')).getByRole('button', { name: '1' })).toHaveAttribute('data-active', 'true'))
  })
})
