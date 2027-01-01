import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import i18n from '../../../i18n'
import RetailPage from '../../../pages/RetailPage'
import * as index from '..'
import * as api from '../retailApi'
import CloseTab from '../CloseTab'
import RetailPolicyPanel from '../RetailPolicyPanel'
import SalesTab from '../SalesTab'
import SaleTab from '../SaleTab'
import { ApiError } from '../../../lib/api'
import UiProvider from '../../../ui/UiProvider'
import { cartCents, centsOf, fromCents, lineCents, nextNumber, restOf, retailErrorText, retailWarningText, splitOf } from '../retailModel'

// The counter page and its tabs, the quick sale in two phases (the
// draft, then the document of the cash register), the sales with their void and return, the daily
// close, the policy panel, the helpers of the amounts in cents.
const office = { id: 3, role: 'office' }
const admin = { id: 1, role: 'admin' }
const officeVoids = { id: 4, role: 'office', policy_roles: { retail_void_roles: 'staff' } }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const wrap = (node, path = '/retail') => render(<UiProvider env="test"><MemoryRouter initialEntries={[path]}>{node}</MemoryRouter></UiProvider>)

function server(routes) {
  const writes = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path, body: init.body ? JSON.parse(init.body) : null })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? path.startsWith(pattern) && method === 'GET' : pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer({ method, path, init }) : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, writes }
}

const POLICY = { retail_require_rt_document: 'require', retail_s0_period: 'weekly', retail_return_restock: false,
  retail_void_roles: 'admins', updated_at: null, updated_by_username: null }
const FORMAT = { id: 7, code: 'BOT075', name: 'Bottiglia 0,75 L', kind: 'bottle', capacity_liters: '0.750' }
const ARTICLE = { id: 4, code: 'EVO075', name: 'Olio del Frantoio', category: 'evo', format: FORMAT }
const RUN = { id: 11, lot_code: 'L26-0004', category: 'evo', best_before: '2028-05-20', harvest_campaign: '', is_organic: false, certification: '' }
const CATALOGUE = {
  date: '2026-11-26', price_list: { id: 1, name: 'Listino 2026', valid_from: '2026-07-01' }, byproducts: [],
  products: [{ article: ARTICLE, run: RUN, available_units: 20, reserved_units: 0, price_list_item_id: 9,
    unit_price: '12.0000', vat_rate: '4.00', vat_included: true, unit_gross: '12.00' }],
}
const LINE = { id: 31, kind: 'finished_product', article: ARTICLE, run: RUN, format: FORMAT, byproduct: null, units: 2, returned_units: 0, liters: '1.50',
  unit_price: '12.0000', vat_rate: '4.00', vat_included: true, amount_gross: '24.00', s0_period: '' }
const DRAFT = {
  id: 21, status: 'draft', sold_on: null, created_at: '2026-11-26T10:00:00+01:00', expires_at: '2026-11-26T12:00:00+01:00', confirmed_at: null,
  customer: null, invoice_requested: false, total_amount: '24.00', amount_cash: '10.00', amount_electronic: '14.00', amount_not_collected: '0.00',
  fiscal_document: null, rt_document_pending: false, void_document: null, lines: [LINE], returns: [], returned_amount: '0.00', einvoice: null,
}
const DOCUMENT = { id: 5, kind: 'commercial', number: '0012-0034', rt_serial: '99MEY000001', issued_on: '2026-11-26', amount: '24.00', voided: false,
  rt_document_kind: 'sale', amount_cash: '10.00', amount_electronic: '14.00', amount_not_collected: '0.00' }
const CONFIRMED = { ...DRAFT, status: 'confirmed', sold_on: '2026-11-26', confirmed_at: '2026-11-26T10:05:00+01:00', fiscal_document: DOCUMENT,
  lines: [{ ...LINE, s0_period: '2026-W48' }] }
const RT_STATUS = { adapter: 'manual', issues: false, connected: null, available: true,
  last_document: { rt_serial: '99MEY000001', number: '0012-0033', issued_on: '2026-11-26' } }

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('retail helpers', () => {
  it('computes the amounts in cents, never with float maths', () => {
    expect(centsOf('12.5')).toBe(1250n)
    expect(centsOf('0,10')).toBe(10n)
    expect(centsOf('1.234')).toBeNull()
    expect(fromCents(2400n)).toBe('24.00')
    expect(fromCents(-5n)).toBe('-0.05')
    // 0.1 + 0.2 in floats is 0.30000000000000004: three units of 0.10 are 0.30
    expect(fromCents(cartCents([{ unit_gross: '0.10', units: '3' }, { unit_gross: '12.00', units: '2' }]))).toBe('24.30')
    // as the server: units × the unit price (4 decimals) at the cent, half up, then the VAT on top
    // when the prices exclude it (12.3456 × 2 is 24.69, never 2 × 12.35)
    expect(fromCents(lineCents({ unit_price: '12.3456', vat_rate: '4.00', vat_included: true, unit_gross: '12.35' }, 2))).toBe('24.69')
    expect(fromCents(lineCents({ unit_price: '12.0000', vat_rate: '4.00', vat_included: false }, 1))).toBe('12.48')
    expect(fromCents(cartCents([{ unit_price: '0.3333', vat_rate: '22.00', vat_included: false, units: '3' }]))).toBe('1.22')
    expect(restOf(2400n, '10.00')).toBe('14.00')
    expect(restOf(2400n, '30.00')).toBe('')
    expect(splitOf(2400n, { cash: '10', electronic: '14', notCollected: '' })).toEqual({ amount_cash: '10.00', amount_electronic: '14.00', amount_not_collected: '0.00' })
    expect(splitOf(2400n, { cash: '10', electronic: '13', notCollected: '' })).toBeNull()
    expect(nextNumber('0012-0034')).toBe('0012-0035')
    expect(nextNumber('0012-9999')).toBe('')
  })

  it('translates the codes of the counter, in Italian and in English', async () => {
    const t = i18n.t.bind(i18n)
    const refusal = new ApiError('', 409, { code: 'rt_amount_mismatch', sale_amount: '24.00', rt_amount: '23.00' })
    expect(retailErrorText(t, refusal, 'retail.sale.confirm_failed')).toMatch(/23,00.*24,00/)
    expect(retailWarningText(t, { code: 'RETAIL_WITHOUT_RT_DOCUMENT' })).toMatch(/senza documento commerciale/)
    expect(retailWarningText(t, { code: 'unknown_code' })).toBe('Avviso: unknown_code')
    // the server asks it once the cash of the window reaches the threshold (total >= limit)
    const split = { code: 'cash_split_suspect', severity: 'warning', total: '5000.00', limit: '5000.00', window_days: 7,
      window_from: '2026-11-13', window_to: '2026-11-27' }
    expect(retailWarningText(t, split)).toMatch(/^I contanti dello stesso cliente dal 13\/11\/26 al 27\/11\/26 raggiungono la soglia \(5000,00\s€ su 5000,00\s€\): conferma con una nota\.$/)
    await i18n.changeLanguage('en')
    try {
      expect(retailWarningText(t, { code: 'return_in_quarantine' })).toMatch(/quarantine/)
      expect(retailWarningText(t, split)).toMatch(/^The cash of the same customer from \S+ to \S+ reaches the limit \(.*5[.,]?000[.,]00.* of .*5[.,]?000[.,]00.*\): confirm with a note\.$/)
    } finally {
      await i18n.changeLanguage('it')
    }
  })
})

describe('the index and the API of the counter', () => {
  it('lists the tabs, the policy panel and the API of the section', () => {
    expect(index.SaleTab).toBe(SaleTab)
    expect(index.SalesTab).toBe(SalesTab)
    expect(index.CloseTab).toBe(CloseTab)
    expect(index.RetailPolicyPanel).toBe(RetailPolicyPanel)
    expect(index.POLICY_SECTION).toBe('retail')
    expect(api.POLICY_PATH).toBe('/admin-policy/retail/')
    expect(index.loadPolicy).toBe(api.loadPolicy)
  })

  it('sends the writes through lib/api.js with their bodies', async () => {
    const { writes } = server([[/^POST /, { sale: DRAFT, warnings: [] }]])
    await api.createSale({ lines: [{ article_id: 4, run_id: 11, units: 2 }] })
    await api.confirmSale(21, { rt_serial: '99MEY000001', number: '0012-0034' })
    await api.voidSale(21, { reason: 'Scontrino annullato' })
    await api.returnSale(21, { lines: [{ line_id: 31, units: 1 }] })
    await api.recordClose({ rt_serial: 'X', z_number: '0001' })
    expect(writes.map((write) => `${write.method} ${write.path}`)).toEqual([
      'POST /retail/sales/', 'POST /retail/sales/21/confirm/', 'POST /retail/sales/21/void/', 'POST /retail/sales/21/return/', 'POST /retail/closes/',
    ])
    expect(writes[1].body).toEqual({ rt_serial: '99MEY000001', number: '0012-0034' })
  })
})

describe('RetailPolicyPanel', () => {
  it('renders nothing outside the staff', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = wrap(<RetailPolicyPanel user={{ role: 'tablet' }} />)
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lets an administrator save only the changed fields, then reloads the user', async () => {
    const { writes } = server([['/admin-policy/retail/', POLICY], [/^PATCH \/admin-policy\/retail\/$/, { ...POLICY, retail_void_roles: 'staff' }]])
    const onSaved = vi.fn()
    wrap(<RetailPolicyPanel user={admin} onSaved={onSaved} />)
    const select = await screen.findByTestId('policy-retail-retail_void_roles')
    expect(screen.getByText('Valori predefiniti, mai modificati.')).toBeInTheDocument()
    expect(screen.getByTestId('policy-retail-save')).toBeDisabled()
    fireEvent.change(select, { target: { value: 'staff' } })
    fireEvent.click(screen.getByTestId('policy-retail-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(writes).toEqual([{ method: 'PATCH', path: '/admin-policy/retail/', body: { retail_void_roles: 'staff' } }])
    expect(screen.getByTestId('policy-retail-saved')).toBeInTheDocument()
    for (const field of ['retail_require_rt_document', 'retail_s0_period', 'retail_return_restock']) {
      expect(screen.getByTestId(`policy-retail-${field}`)).toBeInTheDocument()
    }
    // bulk oil is never sold to a consumer (Reg. UE 2022/2104 art. 4): no rule to choose, nor a word about it
    expect(screen.queryByTestId('policy-retail-retail_bulk_sale')).toBeNull()
    expect(screen.getByTestId('policy-retail-panel')).not.toHaveTextContent(/sfuso/i)
  })

  it('shows the office the rules read only', async () => {
    server([['/admin-policy/retail/', POLICY]])
    wrap(<RetailPolicyPanel user={office} />)
    expect(await screen.findByTestId('policy-retail-read-only')).toBeInTheDocument()
    expect(screen.getByTestId('policy-retail-retail_s0_period')).toBeDisabled()
    expect(screen.queryByTestId('policy-retail-save')).toBeNull()
  })

  it('reads the rules again from the retry of a failed load', async () => {
    let down = true
    const { fetchMock } = server([['/admin-policy/retail/', () => (down ? [{ detail: 'Errore interno.' }, 500] : POLICY)]])
    wrap(<RetailPolicyPanel user={admin} />)
    expect(await screen.findByTestId('policy-retail-error')).toHaveTextContent('Errore interno.')
    const retry = screen.getByTestId('policy-retail-retry')
    expect(retry).toHaveTextContent('Riprova')
    down = false
    fireEvent.click(retry)
    expect(await screen.findByTestId('policy-retail-retail_void_roles')).toHaveValue('admins')
    expect(screen.queryByTestId('policy-retail-error')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('the counter page', () => {
  it('opens on the sale with its three tabs', async () => {
    server([['/retail/catalogue/', CATALOGUE], ['/retail/rt-status/', RT_STATUS]])
    wrap(<RetailPage user={office} />)
    expect(within(screen.getByTestId('retail-page')).getByRole('heading', { name: 'Banco', level: 1 })).toBeInTheDocument()
    expect(['sale', 'sales', 'close'].map((id) => screen.getByTestId(`retail-tab-${id}`).textContent)).toEqual(['Vendita', 'Vendite', 'Chiusura'])
    expect(await screen.findByTestId('retail-product-4-11')).toHaveTextContent('Olio del Frantoio')
  })

  it('books a draft with the split, then confirms it with the document of the till', async () => {
    const { writes } = server([
      ['/retail/catalogue/', CATALOGUE], ['/retail/rt-status/', RT_STATUS],
      [/^POST \/retail\/sales\/$/, [{ sale: DRAFT, warnings: [] }, 201]],
      [/^POST \/retail\/sales\/21\/confirm\/$/, { sale: CONFIRMED, warnings: [] }],
    ])
    wrap(<SaleTab user={office} />)
    fireEvent.click(await screen.findByTestId('retail-add-4-11'))
    fireEvent.change(screen.getByTestId('retail-cart-units-4-11'), { target: { value: '2' } })
    expect(screen.getByTestId('retail-total')).toHaveTextContent('24,00')
    fireEvent.change(screen.getByTestId('retail-pay-cash'), { target: { value: '10.00' } })
    expect(screen.getByTestId('retail-pay-electronic')).toHaveValue('14,00')
    // named by what it does: the sale is created, as a draft that books the units
    expect(screen.getByTestId('retail-draft')).toHaveTextContent(/^Crea la bozza di vendita$/)
    fireEvent.click(screen.getByTestId('retail-draft'))
    expect(await screen.findByTestId('retail-draft-panel')).toHaveTextContent('Bozza n. 21')
    // a day, then a time: «fino al 26/11/26 alle 12:00»
    expect(screen.getByTestId('retail-draft-panel')).toHaveTextContent('prenotata fino al 26/11/26 alle 12:00.')
    expect(writes[0].body).toMatchObject({ lines: [{ article_id: 4, run_id: 11, units: 2 }], amount_cash: '10.00', amount_electronic: '14.00',
      amount_not_collected: '0.00', invoice_requested: false })
    // the serial and the next number come from the last document recorded
    expect(screen.getByTestId('retail-rt-serial')).toHaveValue('99MEY000001')
    expect(screen.getByTestId('retail-rt-number')).toHaveValue('0012-0034')
    // the format in the hint, never an example number in the field
    expect(screen.getByTestId('retail-rt-number')).not.toHaveAttribute('placeholder')
    expect(screen.getByTestId('retail-rt-number')).toHaveAccessibleDescription('Come stampato: chiusura-progressivo (zzzz-nnnn).')
    expect(screen.getByTestId('retail-rt-amount')).toHaveValue('24,00')
    fireEvent.click(screen.getByTestId('retail-confirm'))
    expect(await screen.findByTestId('retail-sale-done')).toHaveTextContent('0012-0034')
    expect(writes[1].path).toBe('/retail/sales/21/confirm/')
    expect(writes[1].body).toMatchObject({ rt_serial: '99MEY000001', number: '0012-0034', amount: '24.00' })
  })

  it("shows the draft's warnings to read before the document, without the informative ones", async () => {
    server([
      ['/retail/catalogue/', CATALOGUE], ['/retail/rt-status/', RT_STATUS],
      [/^POST \/retail\/sales\/$/, [{ sale: DRAFT, warnings: [
        { code: 'RETAIL_WITHOUT_RT_DOCUMENT', severity: 'high' }, { code: 'return_in_quarantine', severity: 'info' },
      ] }, 201]],
    ])
    wrap(<SaleTab user={office} />)
    fireEvent.click(await screen.findByTestId('retail-add-4-11'))
    fireEvent.click(screen.getByTestId('retail-draft'))
    const panel = await screen.findByTestId('retail-draft-panel')
    const shown = within(panel).getByTestId('retail-draft-warnings')
    expect(shown).toHaveTextContent('Avvisi')
    expect(within(shown).getByTestId('retail-draft-warnings-RETAIL_WITHOUT_RT_DOCUMENT')).toHaveTextContent('senza documento commerciale')
    expect(within(shown).queryByTestId('retail-draft-warnings-return_in_quarantine')).toBeNull()
  })

  it('asks the confirmation of a warning and books again with it acknowledged', async () => {
    let calls = 0
    const { writes } = server([
      ['/retail/catalogue/', CATALOGUE], ['/retail/rt-status/', RT_STATUS],
      [/^POST \/retail\/sales\/$/, () => {
        calls += 1
        return calls === 1
          ? [{ code: 'confirmation_required', detail: 'Conferma', warnings: [{ code: 'byproduct_unverified', byproduct_id: 3 }] }, 409]
          : [{ sale: DRAFT, warnings: [] }, 201]
      }],
    ])
    wrap(<SaleTab user={office} />)
    fireEvent.click(await screen.findByTestId('retail-add-4-11'))
    fireEvent.click(screen.getByTestId('retail-draft'))
    expect(await screen.findByTestId('retail-to-confirm-byproduct_unverified')).toHaveTextContent('Il sottoprodotto non è verificato come tale')
    expect(screen.getByTestId('retail-to-confirm')).toHaveTextContent('Da confermare prima di creare la bozza')
    expect(screen.getByTestId('retail-acknowledge')).toHaveTextContent(/^Confermo e creo la bozza$/)
    fireEvent.click(screen.getByTestId('retail-acknowledge'))
    await screen.findByTestId('retail-draft-panel')
    expect(writes[1].body.acknowledge).toEqual(['byproduct_unverified'])
  })

  it('says what the till printed differs from the sale', async () => {
    server([
      ['/retail/catalogue/', CATALOGUE], ['/retail/rt-status/', RT_STATUS],
      [/^POST \/retail\/sales\/$/, [{ sale: DRAFT, warnings: [] }, 201]],
      [/^POST \/retail\/sales\/21\/confirm\/$/, [{ code: 'rt_amount_mismatch', detail: 'Importo diverso', sale_amount: '24.00', rt_amount: '23.00' }, 409]],
    ])
    wrap(<SaleTab user={office} />)
    fireEvent.click(await screen.findByTestId('retail-add-4-11'))
    fireEvent.click(screen.getByTestId('retail-draft'))
    await screen.findByTestId('retail-draft-panel')
    fireEvent.change(screen.getByTestId('retail-rt-amount'), { target: { value: '23.00' } })
    fireEvent.click(screen.getByTestId('retail-confirm'))
    expect(await screen.findByTestId('retail-sale-failed')).toHaveTextContent(/23,00.*24,00/)
    expect(screen.getByTestId('retail-draft-panel')).toBeInTheDocument()
  })

  it('confirms without the document only after the warning, the focus on Annulla', async () => {
    const { writes } = server([
      ['/retail/catalogue/', CATALOGUE], ['/retail/rt-status/', RT_STATUS],
      [/^POST \/retail\/sales\/$/, [{ sale: DRAFT, warnings: [] }, 201]],
      [/^POST \/retail\/sales\/21\/confirm\/$/, { sale: { ...CONFIRMED, fiscal_document: null, rt_document_pending: true },
        warnings: [{ code: 'RETAIL_WITHOUT_RT_DOCUMENT', severity: 'high' }] }],
    ])
    wrap(<SaleTab user={office} />)
    fireEvent.click(await screen.findByTestId('retail-add-4-11'))
    fireEvent.click(screen.getByTestId('retail-draft'))
    fireEvent.click(await screen.findByTestId('retail-confirm-pending'))
    const modal = await screen.findByTestId('retail-pending-modal')
    await waitFor(() => expect(within(modal).getByRole('button', { name: 'Annulla' })).toHaveFocus())
    fireEvent.click(within(modal).getByRole('button', { name: 'Conferma senza documento' }))
    expect(await screen.findByTestId('retail-sale-done-warnings-RETAIL_WITHOUT_RT_DOCUMENT')).toBeInTheDocument()
    expect(writes[1].body).toEqual({ rt_document_pending: true })
  })
})

describe('the sales of the day', () => {
  it('hides the void and the return from the office while the policy says administrators', async () => {
    server([['/retail/sales/', page([CONFIRMED])]])
    wrap(<SalesTab user={office} />)
    expect(await screen.findByTestId('retail-sale-row-21')).toBeInTheDocument()
    expect(screen.getByTestId('retail-sale-document-number-21')).toHaveTextContent('0012-0034')
    expect(screen.queryByTestId('retail-sale-void-21')).toBeNull()
    expect(screen.queryByTestId('retail-sale-return-21')).toBeNull()
  })

  it('voids a sale with the void document after the confirmation', async () => {
    const { writes } = server([
      ['/retail/sales/', page([CONFIRMED])],
      [/^POST \/retail\/sales\/21\/void\/$/, { sale: { ...CONFIRMED, status: 'voided' }, warnings: [] }],
    ])
    wrap(<SalesTab user={officeVoids} />)
    fireEvent.click(await screen.findByTestId('retail-sale-void-21'))
    const flyout = await screen.findByTestId('retail-void-flyout')
    fireEvent.change(within(flyout).getByTestId('retail-void-rt-serial'), { target: { value: '99mey000001' } })
    fireEvent.change(within(flyout).getByTestId('retail-void-rt-number'), { target: { value: '0012-0035' } })
    fireEvent.change(within(flyout).getByTestId('retail-void-reason'), { target: { value: 'Scontrino annullato al banco' } })
    fireEvent.click(within(flyout).getByTestId('retail-void-save'))
    const modal = await screen.findByTestId('retail-void-modal')
    await waitFor(() => expect(within(modal).getByRole('button', { name: 'Annulla' })).toHaveFocus())
    fireEvent.click(within(modal).getByRole('button', { name: 'Annulla la vendita' }))
    expect(await screen.findByTestId('retail-sales-done')).toHaveTextContent('Vendita n. 21 annullata')
    expect(writes[0]).toMatchObject({ path: '/retail/sales/21/void/', body: { reason: 'Scontrino annullato al banco', rt_serial: '99MEY000001', number: '0012-0035' } })
  })

  it('returns units of a line with the return document', async () => {
    const { writes } = server([
      ['/retail/sales/', page([CONFIRMED])],
      [/^POST \/retail\/sales\/21\/return\/$/, [{ sale: CONFIRMED, return: { id: 2 }, warnings: [{ code: 'return_in_quarantine' }] }, 201]],
    ])
    wrap(<SalesTab user={admin} />)
    fireEvent.click(await screen.findByTestId('retail-sale-return-21'))
    const flyout = await screen.findByTestId('retail-return-flyout')
    fireEvent.change(within(flyout).getByTestId('retail-return-units-31'), { target: { value: '1' } })
    fireEvent.change(within(flyout).getByTestId('retail-return-rt-serial'), { target: { value: '99MEY000001' } })
    fireEvent.change(within(flyout).getByTestId('retail-return-rt-number'), { target: { value: '0012-0036' } })
    fireEvent.change(within(flyout).getByTestId('retail-return-reason'), { target: { value: 'Bottiglia con il tappo difettoso' } })
    fireEvent.click(within(flyout).getByTestId('retail-return-save'))
    expect(await screen.findByTestId('retail-sales-done-warnings-return_in_quarantine')).toBeInTheDocument()
    expect(writes[0].body).toMatchObject({ lines: [{ line_id: 31, units: 1 }], number: '0012-0036', reason: 'Bottiglia con il tappo difettoso' })
  })
})

describe('the daily close', () => {
  it('records the Z totals and shows a difference from the documents', async () => {
    const DAY = { date: '2026-11-26', sales: { confirmed: 1, voided: 0, drafts: 0, without_document: 0, total: '24.00', cash: '10.00', electronic: '14.00',
      not_collected: '0.00' }, registers: [{ rt_serial: '99MEY000001', documents: 1, total: '24.00', cash: '10.00', electronic: '14.00', not_collected: '0.00', close: null }] }
    const S0 = { id: 8, source_key: 'retail:11:2026-W48', period: '2026-W48', code: 'S0', status: 'draft', action: 'insert', revision: 0,
      operation_date: '2026-11-29', due_date: '2026-12-05', oil_liters: '1.50', run: RUN }
    const { writes } = server([
      ['/retail/day/', DAY], ['/retail/closes/', page([])], ['/retail/s0/', page([S0])], ['/retail/quarantine/', { results: [] }],
      [/^POST \/retail\/closes\/$/, [{ close: { id: 3, z_number: '0012', comparison: { matches: false, difference_total: '-1.00' } },
        warnings: [{ code: 'RT_DAILY_TOTAL_MISMATCH', difference: '-1.00' }] }, 201]],
    ])
    wrap(<CloseTab user={office} />)
    expect(await screen.findByTestId('retail-s0-row-8')).toHaveTextContent('2026-W48')
    expect(screen.getByTestId('retail-s0-liters-8')).toHaveTextContent('1,5')
    expect(screen.getByTestId('retail-day-total')).toHaveTextContent('24,00')
    expect(screen.getByTestId('retail-close-rt_serial')).toHaveValue('99MEY000001')
    fireEvent.change(screen.getByTestId('retail-close-z_number'), { target: { value: '0012' } })
    fireEvent.change(screen.getByTestId('retail-close-total_amount'), { target: { value: '23.00' } })
    fireEvent.change(screen.getByTestId('retail-close-amount_cash'), { target: { value: '9.00' } })
    fireEvent.change(screen.getByTestId('retail-close-amount_electronic'), { target: { value: '14.00' } })
    fireEvent.click(screen.getByTestId('retail-close-save'))
    expect(await screen.findByTestId('retail-close-warnings-RT_DAILY_TOTAL_MISMATCH')).toHaveTextContent('-1,00')
    expect(writes[0].body).toMatchObject({ rt_serial: '99MEY000001', z_number: '0012', total_amount: '23.00', amount_cash: '9.00',
      amount_electronic: '14.00', amount_not_collected: '0.00' })
    // the office restocks nothing while the policy says administrators
    expect(screen.queryByTestId(/^retail-restock-/)).toBeNull()
  })
})
