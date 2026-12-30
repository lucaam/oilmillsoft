import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// the picker searches the customers on the server: a button that picks the member C0007 is enough here
vi.mock('../../../ui/CustomerPicker', () => ({
  default: ({ onChange, disabled, 'data-test-subj': subj }) => <button type="button" disabled={disabled} data-test-subj={subj} onClick={() => onChange(7)}>pick</button>,
}))

import i18n from '../../../i18n'
import { ApiError } from '../../../lib/api'
import { renderUi } from '../../../test/renderUi'
import SaleTab from '../SaleTab'
import { retailErrorText } from '../retailModel'

// A sale of the counter is priced for its customer: a member pays the member's price, which the
// catalogue gives for the customer chosen; a lot still to classify is never sold.
const office = { id: 3, role: 'office' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const ARTICLE = { id: 4, code: 'EVO075', name: 'Olio del Frantoio', category: 'evo', format: { id: 7, code: 'BOT075' } }
const RUN = { id: 11, lot_code: 'L26-0004', category: 'evo', best_before: null }
const row = (unitPrice, run = RUN) => ({
  article: ARTICLE, run, available_units: 20, reserved_units: 0, price_list_item_id: 9, unit_price: `${unitPrice}.0000`, vat_rate: '4.00',
  vat_included: true, unit_gross: `${unitPrice}.00`,
})
const catalogue = (rows) => ({ date: '2026-11-26', price_list: { id: 1, name: 'Listino 2026' }, byproducts: [], products: rows })

function server(routes) {
  const requests = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    requests.push({ method, path, body: init.body ? JSON.parse(init.body) : null })
    for (const [pattern, answer] of routes) {
      if (pattern.test(`${method} ${path}`)) return Array.isArray(answer) ? response(answer[0], answer[1]) : response(answer)
    }
    throw new Error(`request not expected: ${method} ${path}`)
  }))
  return { requests }
}

afterEach(() => vi.unstubAllGlobals())

describe('a sale to a member', () => {
  it('reads the catalogue for the customer chosen, at the member price, and proposes the payment again', async () => {
    const { requests } = server([
      [/^GET \/retail\/catalogue\/\?customer_id=7$/, catalogue([row(10)])],
      [/^GET \/retail\/catalogue\/$/, catalogue([row(12)])],
      [/^GET \/retail\/rt-status\//, { last_document: null }],
      [/^POST \/retail\/sales\/$/, [{ sale: { id: 21, status: 'draft', total_amount: '20.00', expires_at: '2026-11-26T12:00:00+01:00' }, warnings: [] }, 201]],
    ])
    renderUi(<SaleTab user={office} />)
    fireEvent.click(await screen.findByTestId('retail-add-4-11'))
    fireEvent.change(screen.getByTestId('retail-cart-units-4-11'), { target: { value: '2' } })
    expect(screen.getByTestId('retail-total')).toHaveTextContent('24,00')
    fireEvent.click(screen.getByTestId('retail-pay-all-pos'))
    fireEvent.click(screen.getByTestId('retail-customer'))
    await waitFor(() => expect(screen.getByTestId('retail-total')).toHaveTextContent('20,00'))
    expect(screen.getByTestId('retail-pay-cash')).toHaveValue('20,00')
    fireEvent.click(screen.getByTestId('retail-draft'))
    await waitFor(() => expect(requests.some((request) => request.method === 'POST')).toBe(true))
    expect(requests.find((request) => request.method === 'POST').body).toMatchObject({
      lines: [{ article_id: 4, run_id: 11, units: 2 }], customer_id: 7, amount_cash: '20.00', amount_electronic: '0.00', amount_not_collected: '0.00',
    })
  })
})

describe('a lot still to classify', () => {
  // the catalogue never lists it (its category is not the article's): only a refusal can say so
  it('is refused by the server with its own words', async () => {
    await i18n.changeLanguage('it')
    const error = new ApiError('Il lotto è in attesa di classificazione.', 409, { code: 'category_unclassified_sale', lot_code: 'L26-0005' })
    expect(retailErrorText(i18n.t, error, 'retail.sale.draft_failed')).toBe('Il lotto L26-0005 è in attesa di classificazione: non si vende, non si regala e non va al punto vendita.')
  })

  it('names a lot reclassified lampante by its own code', async () => {
    await i18n.changeLanguage('it')
    const lampante = new ApiError('Il lotto L26-0006 è olio lampante: non si vende, non si regala e non va al punto vendita.', 409, { code: 'category_lampante_sale', run_id: 13, lot_code: 'L26-0006', category: 'lampante' })
    expect(retailErrorText(i18n.t, lampante, 'retail.sale.draft_failed')).toBe('Il lotto L26-0006 è olio lampante: non si vende, non si regala e non va al punto vendita.')
    expect(retailErrorText(i18n.getFixedT('en'), lampante, 'retail.sale.draft_failed')).toBe('Lot L26-0006 is lampante oil: it is not sold, given away or sent to a company shop.')
  })

  it('keeps the category refusal for any other category, whatever it says', async () => {
    await i18n.changeLanguage('it')
    // what is left of sale_category_not_retail: a category neither packageable, pending nor lampante
    const other = new ApiError('Il lotto L26-0007 () non si vende al consumatore.', 409, { code: 'sale_category_not_retail', run_id: 14, category: 'refined' })
    expect(retailErrorText(i18n.t, other, 'retail.sale.draft_failed')).toBe('Questa categoria di olio non si vende al consumatore.')
    const pending = new ApiError('x', 409, { code: 'sale_category_not_retail', run_id: 12, category: 'pending' })
    expect(retailErrorText(i18n.t, pending, 'retail.sale.draft_failed')).toBe('Questa categoria di olio non si vende al consumatore.')
  })
})
