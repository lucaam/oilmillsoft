import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import { clickArmed, expectNoSubmit } from '../../../test/confirm'

vi.mock('../../../ui/CustomerPicker', () => ({
  default: ({ onChange, error, 'data-test-subj': subj }) => (
    <>
      <button type="button" data-test-subj={subj} onClick={() => onChange(7)}>pick</button>
      {error && <div data-test-subj={`${subj}-field-error`}>{error}</div>}
    </>
  ),
}))

import i18n from '../../../i18n'
import PurchasesPage from '../../../pages/PurchasesPage'
import BulkSalesTab from '../BulkSalesTab'
import ContractsTab from '../ContractsTab'
import DocumentsTab from '../DocumentsTab'
import IntakesTab from '../IntakesTab'
import OilPurchasesTab from '../OilPurchasesTab'
import { findToast } from '../../../test/toasts'

// What the tabs of the purchases page send and show, written before their move to Mantine: the
// filters of the lists, an intake recorded from a validated weighing, the contract of an intake, a
// contract edited, the voids with their reason, one write per double click. Library-independent:
// subjects, roles and the requests at the fetch boundary.
const office = { id: 3, role: 'office', policy_roles: { supplier_payment_void_roles: 'admins' } }
const admin = { id: 1, role: 'admin', policy_roles: { supplier_payment_void_roles: 'admins' } }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const wrap = (node, path = '/purchases') => renderUi(node, { route: path })
const REASON = 'Registrata per errore di battitura'

// routes: [[pattern, answer]]: a string matches a GET whose path starts with it, a RegExp "METHOD path?query"
function server(routes) {
  const writes = []
  const reads = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method === 'GET') reads.push(full)
    else writes.push({ method, path: full, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body ?? null })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? method === 'GET' && full.startsWith(pattern) : pattern.test(`${method} ${full}`)) {
        const value = typeof answer === 'function' ? answer() : answer
        if (value instanceof Promise) return value
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  }))
  return { writes, reads }
}

const SUPPLIER = { id: 7, customer_number: 'C0007', full_name: 'Rossi Mario', is_olive_trader: false }
const CONTRACT = {
  id: 4, number_text: '1/2026', counterparty: SUPPLIER, subject: 'olives', start_date: '2026-10-01', end_date: '2027-09-30', expected_kg: null,
  max_kg: '50000.000', is_organic: false, certification: '', certification_name: '', harvest_method: '', max_days_harvest_to_delivery: null,
  price_mode: 'per_kg_olives', price_criterion: '', price_fixing_date: null, yield_basis: 'industrial', conventional_yield_percent: null,
  payment_terms_days: null, payment_terms: '', delivery_terms: '', signed_on: '2026-09-30', signed_file: null, derogation_reason: '', notes: '',
  duration_warning: null, prices: [], voided_at: null, void_reason: '',
}
const intake = (fields = {}) => ({
  id: 11, weighing_id: 101, kind: 'purchase', supplier: SUPPLIER, contract_id: null, contract_number: null, kg: '1250.000',
  received_at: '2026-11-26T10:20:00+01:00', queue_ticket_id: null, receipt_number: 12, trader_acquired_at: null, price_status: 'open',
  price_mode: null, yield_percent: null, yield_basis: null, oil_kg: null, category: null, unit_price: null, amount: null, amount_fixed_on: null,
  price_lines: [], warnings: [], pending_confirmations: [], confirmation_reason: '', sian_key: 'intake:11', payable: null, document_missing: null,
  voided_at: null, void_reason: '', ...fields,
})
const SALE = {
  id: 8, destination: 'sale', buyer: SUPPLIER, recipient: null, delivered_at: '2026-11-26T09:00:00+01:00', taxable_amount: '650.00',
  total_amount: '676.00', delivery_note: null, lines: [{ tank_id: 5, tank_code: 'P1', kg: '100.00', category: 'evo' }], voided_at: null,
}

// the query of the reads of `path` (the page size of a list aside), one object each
const queriesOf = (reads, path) => reads.filter((read) => read.split('?')[0] === path).map((read) => {
  const query = Object.fromEntries(new URLSearchParams(read.split('?')[1] ?? ''))
  delete query.page_size
  return query
})

afterEach(() => vi.unstubAllGlobals())

describe('PurchasesPage', () => {
  it('gives the office its seven tabs in order and opens the one asked by ?tab=', async () => {
    server([['/supplier-payments/payables/', { count: 0, results: [] }], ['/supplier-payments/', page([])]])
    wrap(<PurchasesPage user={office} />, '/purchases?tab=payments')
    expect(screen.getAllByTestId(/^purchases-tab-/).map((tab) => tab.getAttribute('data-test-subj'))).toEqual([
      'purchases-tab-intakes', 'purchases-tab-partite', 'purchases-tab-contracts', 'purchases-tab-oil', 'purchases-tab-sales',
      'purchases-tab-documents', 'purchases-tab-payments'])
    expect(screen.getByTestId('purchases-tab-payments')).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByTestId('payables-table')).toBeInTheDocument()
  })
})

describe('IntakesTab', () => {
  it('reads the intakes by their valuation and with the voided ones on request', async () => {
    const { reads } = server([['/purchases/intakes/', page([intake()])]])
    wrap(<IntakesTab user={office} />)
    expect(await screen.findByTestId('intake-row-11')).toBeInTheDocument()
    expect(queriesOf(reads, '/purchases/intakes/')).toEqual([{}])
    fireEvent.change(screen.getByTestId('intake-filter-status'), { target: { value: 'priced' } })
    await waitFor(() => expect(queriesOf(reads, '/purchases/intakes/')).toContainEqual({ price_status: 'priced' }))
    fireEvent.click(screen.getByTestId('intake-include-voided'))
    await waitFor(() => expect(queriesOf(reads, '/purchases/intakes/')).toContainEqual({ price_status: 'priced', include_voided: 'true' }))
  })

  it('shows by chips the intakes waiting for a confirmation or for their supplier\'s document', async () => {
    const waiting = intake({ id: 12, pending_confirmations: [{ code: 'contract_missing', severity: 'warning', confirm: true }] })
    const undocumented = intake({ id: 13, document_missing: { code: 'PURCHASE_DOCUMENT_MISSING', since: '2026-12-16' } })
    server([['/purchases/intakes/', page([intake(), waiting, undocumented])]])
    wrap(<IntakesTab user={office} />)
    expect(await screen.findByTestId('intake-row-11')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('data-table-chip-to_confirm'))
    await waitFor(() => expect(screen.queryByTestId('intake-row-11')).toBeNull())
    expect(screen.getByTestId('intake-row-12')).toBeInTheDocument()
    expect(screen.queryByTestId('intake-row-13')).toBeNull()
    fireEvent.click(screen.getByTestId('data-table-chip-to_confirm'))
    fireEvent.click(screen.getByTestId('data-table-chip-document_missing'))
    await waitFor(() => expect(screen.queryByTestId('intake-row-12')).toBeNull())
    expect(screen.getByTestId('intake-row-13')).toBeInTheDocument()
  })

  it('records the intake of a validated own weighing with its kind, then opens it', async () => {
    const { writes } = server([
      [/^POST \/purchases\/intakes\/$/, [intake({ id: 12, weighing_id: 101, kind: 'own_harvest', supplier: null }), 201]],
      ['/purchases/contracts/', page([])],
      ['/purchases/intakes/', page([])],
    ])
    wrap(<IntakesTab user={office} />)
    const weighing = await screen.findByTestId('intake-record-weighing')
    fireEvent.change(weighing, { target: { value: 'abc' } })
    fireEvent.click(screen.getByTestId('intake-record'))
    expect(await screen.findByText('Indica il numero della pesata.')).toBeInTheDocument()
    expect(writes).toEqual([])
    fireEvent.change(weighing, { target: { value: '101' } })
    fireEvent.change(screen.getByTestId('intake-record-kind'), { target: { value: 'own_harvest' } })
    fireEvent.click(screen.getByTestId('intake-record'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/purchases/intakes/', body: { weighing_id: 101, kind: 'own_harvest' } })
    expect(await screen.findByTestId('intake-flyout')).toHaveTextContent('#12')
    await findToast('Assunzione #12 registrata', 'green')
  })

  it('saves the contract of an intake, and voids it with a reason, a short one sending nothing', async () => {
    const { writes } = server([
      [/^PATCH \/purchases\/intakes\/11\/$/, intake({ contract_id: 4, contract_number: '1/2026' })],
      [/^POST \/purchases\/intakes\/11\/void\/$/, intake({ voided_at: '2026-11-27T10:00:00+01:00', void_reason: REASON })],
      ['/purchases/contracts/', page([CONTRACT])],
      ['/purchases/intakes/', page([intake()])],
    ])
    wrap(<IntakesTab user={office} />)
    fireEvent.click(await screen.findByTestId('intake-open-11'))
    const flyout = await screen.findByTestId('intake-flyout')
    await waitFor(() => expect(within(flyout).getByRole('option', { name: /^1\/2026/ })).toBeInTheDocument())
    fireEvent.change(within(flyout).getByTestId('intake-contract'), { target: { value: '4' } })
    fireEvent.click(within(flyout).getByTestId('intake-contract-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'PATCH', path: '/purchases/intakes/11/', body: { contract_id: 4 } })
    fireEvent.click(within(screen.getByTestId('intake-flyout')).getByTestId('intake-void'))
    const modal = await screen.findByTestId('intake-void-modal')
    fireEvent.change(within(modal).getByTestId('intake-void-reason'), { target: { value: 'Errore' } })
    fireEvent.click(within(modal).getByTestId('intake-void-confirm'))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(writes).toHaveLength(1)
    fireEvent.change(within(modal).getByTestId('intake-void-reason'), { target: { value: REASON } })
    fireEvent.click(within(modal).getByTestId('intake-void-confirm'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1]).toMatchObject({ method: 'POST', path: '/purchases/intakes/11/void/', body: { reason: REASON } })
    await waitFor(() => expect(screen.queryByTestId('intake-void-modal')).toBeNull())
  })
})

describe('the intakes that are not purchases', () => {
  it.each([
    ['contribution', 'Il conferimento del socio si valorizza e si paga con la liquidazione della Cooperativa.'],
    ['own_harvest', 'Le olive proprie non si valorizzano né si pagano.'],
  ])('offers neither the valuation nor the approval of an intake %s, never paid twice', async (kind, note) => {
    server([['/purchases/contracts/', page([])],
      ['/purchases/intakes/', page([intake({ kind, supplier: kind === 'own_harvest' ? null : SUPPLIER, price_status: 'priced', unit_price: '0.8000', amount: '1000.00' })])]])
    wrap(<IntakesTab user={admin} />)
    fireEvent.click(await screen.findByTestId('intake-open-11'))
    const flyout = await screen.findByTestId('intake-flyout')
    expect(within(flyout).getByTestId('intake-not-valued')).toHaveTextContent(note)
    expect(within(flyout).queryByTestId('intake-price')).toBeNull()
    expect(within(flyout).queryByTestId('intake-unit-price')).toBeNull()
    expect(within(flyout).queryByTestId('intake-approve')).toBeNull()
    expect(within(flyout).getByTestId('intake-void')).toBeInTheDocument()
  })

  it('revokes the approval of a purchase, saying which intakes keep it', async () => {
    const { writes } = server([['/purchases/contracts/', page([])],
      ['/purchases/intakes/', page([intake({ price_status: 'approved', unit_price: '0.8000', amount: '1000.00' })])],
      [/^POST \/purchases\/intakes\/11\/revoke-approval\/$/, [{ detail: 'x', code: 'intake_invoiced', intake_id: 11 }, 409]]])
    wrap(<IntakesTab user={admin} />)
    fireEvent.click(await screen.findByTestId('intake-open-11'))
    fireEvent.click(within(await screen.findByTestId('intake-flyout')).getByTestId('intake-revoke'))
    const modal = await screen.findByTestId('intake-revoke-modal')
    expect(modal).toHaveTextContent("Non si revoca un'assunzione pagata, autofatturata o in un documento del fornitore.")
    fireEvent.change(within(modal).getByTestId('intake-revoke-reason'), { target: { value: REASON } })
    fireEvent.click(within(modal).getByTestId('intake-revoke-confirm'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(await within(modal).findByText(/elimina la bozza, annulla l'autofattura scartata dallo SdI o annulla il documento del fornitore/)).toBeInTheDocument()
  })

  it('names the case of a contribution that cannot be voided (409 intake_settled)', async () => {
    const { ApiError } = await import('../../../lib/api')
    const { errorText } = await import('../purchasesApi')
    const settled = (data) => errorText(new ApiError('x', 409, { code: 'intake_settled', intake_id: 11, detail: 'x', ...data }), 'purchases.intakes.void_failed')
    expect(settled({ plan_ids: [4], settlement_ids: [] })).toBe('Il conferimento è in un piano di liquidazione approvato: non si storna più.')
    // the members' settlements are the administrators': the office asks one
    expect(settled({ plan_ids: [], settlement_ids: [9] })).toBe('Il socio ha acconti nella campagna: chiedi a un amministratore di stornarli (Soci › Liquidazioni).')
    // an administrator settles the members: the text says to void them
    const advances = new ApiError('x', 409, { code: 'intake_settled', intake_id: 11, detail: 'x', plan_ids: [], settlement_ids: [9] })
    expect(errorText(advances, 'purchases.intakes.void_failed', { user: { role: 'admin' } }))
      .toBe('Il socio ha acconti nella campagna: storna prima gli acconti (Soci › Liquidazioni), e di un acconto pagato prima i suoi pagamenti.')
    expect(errorText(advances, 'purchases.intakes.void_failed', { user: { role: 'office' } })).toMatch(/chiedi a un amministratore/)
  })

  it('says to revoke the approval of a priced intake before voiding it (409 intake_approved), to who can', async () => {
    const { ApiError } = await import('../../../lib/api')
    const { errorText } = await import('../purchasesApi')
    const approved = new ApiError('x', 409, { code: 'intake_approved', intake_id: 11, detail: "Revoca prima l'approvazione del prezzo." })
    // the approval is the administrators' (purchases.prices): the office is told who revokes it
    expect(errorText(approved, 'purchases.intakes.void_failed', { user: { role: 'admin' } })).toBe("Il prezzo dell'assunzione è approvato: revoca prima l'approvazione, poi stornala.")
    expect(errorText(approved, 'purchases.intakes.void_failed', { user: { role: 'office' } }))
      .toBe("Il prezzo dell'assunzione è approvato: un amministratore ne revoca l'approvazione, poi si storna.")
    expect(errorText(approved, 'purchases.intakes.void_failed')).toMatch(/un amministratore ne revoca/)
  })

  it('revokes the approval of a contribution approved when contributions were still valued here (old data), then reads the list again', async () => {
    const approved = intake({ kind: 'contribution', supplier: SUPPLIER, price_status: 'approved', unit_price: '0.8000', amount: '1000.00' })
    let current = approved
    const { writes, reads } = server([['/purchases/contracts/', page([])],
      ['/purchases/intakes/', () => page([current])],
      [/^POST \/purchases\/intakes\/11\/revoke-approval\/$/, () => {
        current = { ...approved, price_status: 'priced' }
        return current
      }]])
    wrap(<IntakesTab user={admin} />)
    fireEvent.click(await screen.findByTestId('intake-open-11'))
    const flyout = await screen.findByTestId('intake-flyout')
    expect(within(flyout).getByTestId('intake-not-valued')).toBeInTheDocument()
    // the SIAN key is the server's: never on screen
    expect(within(flyout).getByTestId('intake-details')).not.toHaveTextContent('intake:11')
    expect(flyout).not.toHaveTextContent('intake:11')
    // a contribution is not valued nor approved here: only the way out of the old approval
    expect(within(flyout).queryByTestId('intake-approve')).toBeNull()
    expect(within(flyout).queryByTestId('intake-void')).toBeNull()
    fireEvent.click(within(flyout).getByTestId('intake-revoke'))
    const modal = await screen.findByTestId('intake-revoke-modal')
    // a contribution goes back to be valued, for the plan: not «la valorizzazione torna modificabile»
    expect(modal).toHaveTextContent('Il conferimento torna da valorizzare')
    expect(modal).not.toHaveTextContent('torna modificabile')
    // the reason has the server's limits: a short one sends nothing
    fireEvent.change(within(modal).getByTestId('intake-revoke-reason'), { target: { value: 'Errore' } })
    fireEvent.click(within(modal).getByTestId('intake-revoke-confirm'))
    expect(writes).toEqual([])
    fireEvent.change(within(modal).getByTestId('intake-revoke-reason'), { target: { value: REASON } })
    const listReads = reads.filter((read) => read.startsWith('/purchases/intakes/')).length
    fireEvent.click(within(modal).getByTestId('intake-revoke-confirm'))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/purchases/intakes/11/revoke-approval/', body: { reason: REASON } }]))
    await findToast("Approvazione dell'assunzione #11 revocata", 'green')
    await waitFor(() => expect(screen.queryByTestId('intake-revoke-modal')).toBeNull())
    await waitFor(() => expect(reads.filter((read) => read.startsWith('/purchases/intakes/')).length).toBeGreaterThan(listReads))
    const after = await screen.findByTestId('intake-flyout')
    await waitFor(() => expect(within(after).getByTestId('intake-price-status')).toHaveAttribute('data-status', 'priced'))
    expect(within(after).queryByTestId('intake-revoke')).toBeNull()
    // priced again, it can be voided
    expect(within(after).getByTestId('intake-void')).toBeInTheDocument()
  })

  it('says what revoking the approval of own olives leaves: never «la valorizzazione torna modificabile»', async () => {
    server([['/purchases/contracts/', page([])],
      ['/purchases/intakes/', page([intake({ kind: 'own_harvest', supplier: null, price_status: 'approved', unit_price: '0.8000', amount: '1000.00' })])]])
    wrap(<IntakesTab user={admin} />)
    fireEvent.click(await screen.findByTestId('intake-open-11'))
    fireEvent.click(within(await screen.findByTestId('intake-flyout')).getByTestId('intake-revoke'))
    const modal = await screen.findByTestId('intake-revoke-modal')
    // since #3 they go back to open, as a member's contribution does
    expect(modal).toHaveTextContent('Le olive proprie tornano da valorizzare')
    expect(modal).not.toHaveTextContent('torna modificabile')
  })

  it('sorts the partita column as it reads: by campaign, then by the number in it', async () => {
    window.localStorage.clear() // the columns shown are kept per table
    const rows = [
      intake({ id: 40, weighing_id: 140, queue_ticket_id: 40, queue_number: 10, campaign: '2026/27' }),
      intake({ id: 50, weighing_id: 150, queue_ticket_id: 50, queue_number: 2, campaign: '2026/27' }),
      intake({ id: 30, weighing_id: 130, queue_ticket_id: 99, queue_number: 7, campaign: '2025/26' }),
    ]
    server([['/purchases/contracts/', page([])], ['/purchases/intakes/', page(rows)]])
    wrap(<IntakesTab user={admin} />)
    const table = await screen.findByTestId('intake-table')
    fireEvent.click(within(table).getByTestId('data-table-columns'))
    fireEvent.click(screen.getByTestId('data-table-column-queue_ticket_id'))
    fireEvent.click(await within(table).findByTestId('data-table-sort-queue_ticket_id'))
    await waitFor(() => {
      const order = within(table).getAllByText(/^n\. \d+$/).map((cell) => cell.textContent)
      expect(order).toEqual(['n. 7', 'n. 2', 'n. 10'])
    })
  })

  it('names the partita by its number in the list too', async () => {
    window.localStorage.clear() // the columns shown are kept per table
    server([['/purchases/contracts/', page([])], ['/purchases/intakes/', page([intake({ queue_ticket_id: 41, queue_number: 8 })])]])
    wrap(<IntakesTab user={admin} />)
    const table = await screen.findByTestId('intake-table')
    fireEvent.click(within(table).getByTestId('data-table-columns'))
    fireEvent.click(screen.getByTestId('data-table-column-queue_ticket_id'))
    expect(await within(table).findByText('n. 8')).toBeInTheDocument()
    expect(table).not.toHaveTextContent('#41')
  })

  it('names the partita of an intake by its number, never by its internal id', async () => {
    server([['/purchases/contracts/', page([])], ['/purchases/intakes/', page([intake({ queue_ticket_id: 41, queue_number: 8 })])]])
    wrap(<IntakesTab user={admin} />)
    fireEvent.click(await screen.findByTestId('intake-open-11'))
    const flyout = await screen.findByTestId('intake-flyout')
    expect(flyout).toHaveTextContent('n. 8')
    expect(flyout).not.toHaveTextContent('#41')
  })

  it('offers no revocation of an approval once the intake is paid, nor to the office', async () => {
    const paid = intake({ price_status: 'approved', unit_price: '0.8000', amount: '1000.00',
      payable: { kind: 'intake', id: 11, state: 'open', due_date: '2026-12-26', paid: '200.00', residual: '800.00', warnings: [] } })
    server([['/purchases/contracts/', page([])], ['/purchases/intakes/', page([paid])]])
    const { unmount } = wrap(<IntakesTab user={admin} />)
    fireEvent.click(await screen.findByTestId('intake-open-11'))
    expect(within(await screen.findByTestId('intake-flyout')).queryByTestId('intake-revoke')).toBeNull()
    unmount()
    server([['/purchases/contracts/', page([])], ['/purchases/intakes/', page([{ ...paid, payable: { ...paid.payable, paid: '0.00', residual: '1000.00' } }])]])
    const second = wrap(<IntakesTab user={admin} />)
    fireEvent.click(await screen.findByTestId('intake-open-11'))
    expect(within(await screen.findByTestId('intake-flyout')).getByTestId('intake-revoke')).toBeInTheDocument()
    second.unmount()
    // invoiced (in a live self-invoice or document) and not paid yet: the server refuses it too
    server([['/purchases/contracts/', page([])], ['/purchases/intakes/', page([{ ...paid, invoiced: true, payable: { ...paid.payable, paid: '0.00' } }])]])
    const third = wrap(<IntakesTab user={admin} />)
    fireEvent.click(await screen.findByTestId('intake-open-11'))
    expect(within(await screen.findByTestId('intake-flyout')).queryByTestId('intake-revoke')).toBeNull()
    third.unmount()
    server([['/purchases/contracts/', page([])], ['/purchases/intakes/', page([{ ...paid, payable: { ...paid.payable, paid: '0.00' } }])]])
    wrap(<IntakesTab user={office} />)
    fireEvent.click(await screen.findByTestId('intake-open-11'))
    expect(within(await screen.findByTestId('intake-flyout')).queryByTestId('intake-revoke')).toBeNull()
  })

  it('says a failed revocation without a code in its own words', async () => {
    server([['/purchases/contracts/', page([])],
      ['/purchases/intakes/', page([intake({ price_status: 'approved', unit_price: '0.8000', amount: '1000.00' })])],
      [/^POST \/purchases\/intakes\/11\/revoke-approval\/$/, () => Promise.reject(new TypeError('Failed to fetch'))]])
    wrap(<IntakesTab user={admin} />)
    fireEvent.click(await screen.findByTestId('intake-open-11'))
    fireEvent.click(within(await screen.findByTestId('intake-flyout')).getByTestId('intake-revoke'))
    const modal = await screen.findByTestId('intake-revoke-modal')
    fireEvent.change(within(modal).getByTestId('intake-revoke-reason'), { target: { value: REASON } })
    fireEvent.click(within(modal).getByTestId('intake-revoke-confirm'))
    expect(await within(modal).findByTestId('intake-revoke-error')).toHaveTextContent('Approvazione non revocata')
    expect(modal).not.toHaveTextContent('purchases.intakes')
  })

  it('values and approves the olives bought, and names the refusal of any other', async () => {
    server([['/purchases/contracts/', page([])], ['/purchases/intakes/', page([intake({ price_status: 'priced', unit_price: '0.8000', amount: '1000.00' })])]])
    wrap(<IntakesTab user={admin} />)
    fireEvent.click(await screen.findByTestId('intake-open-11'))
    const flyout = await screen.findByTestId('intake-flyout')
    expect(within(flyout).getByTestId('intake-price')).toBeInTheDocument()
    expect(within(flyout).getByTestId('intake-approve')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('intake-not-valued')).toBeNull()
    const { ApiError } = await import('../../../lib/api')
    const { errorText } = await import('../purchasesApi')
    expect(errorText(new ApiError('x', 409, { code: 'intake_not_purchase', intake_id: 11, kind: 'contribution', detail: 'x' }), 'purchases.intakes.price_failed'))
      .toBe('Si valorizzano e si pagano solo le olive acquistate.')
    // the server frees an intake only from a draft, a rejected self-invoice or a voided supplier's document
    expect(errorText(new ApiError('x', 409, { code: 'intake_invoiced', intake_id: 11, einvoice_id: 4, detail: 'x' }), 'purchases.intakes.void_failed'))
      .toBe("L'assunzione è in un'autofattura o in un documento del fornitore: elimina la bozza, annulla l'autofattura scartata dallo SdI o annulla il documento del fornitore. Un'autofattura emessa non si rettifica nel programma.")
  })
})

describe('ContractsTab', () => {
  it('sends only the changed fields of a contract, and reads the voided ones on request', async () => {
    const { writes, reads } = server([
      [/^PATCH \/purchases\/contracts\/4\/$/, { ...CONTRACT, max_kg: '60000.000', warnings: [] }],
      ['/purchases/contracts/', page([CONTRACT])],
    ])
    wrap(<ContractsTab user={admin} />)
    fireEvent.click(await screen.findByTestId('contract-open-4'))
    const flyout = await screen.findByTestId('contract-flyout')
    expect(within(flyout).getByTestId('contract-save')).toBeDisabled()
    fireEvent.change(within(flyout).getByTestId('contract-max_kg'), { target: { value: '60000' } })
    fireEvent.click(within(flyout).getByTestId('contract-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({ method: 'PATCH', path: '/purchases/contracts/4/', body: { max_kg: '60000' } })
    fireEvent.click(within(screen.getByTestId('contract-flyout')).getByTestId('contract-cancel'))
    await waitFor(() => expect(screen.queryByTestId('contract-flyout')).toBeNull())
    fireEvent.click(screen.getByTestId('contract-include-voided'))
    await waitFor(() => expect(queriesOf(reads, '/purchases/contracts/')).toContainEqual({ include_voided: 'true' }))
  })
})

describe('the cultivar of a contract', () => {
  it('records the cultivar of a new contract and a premium for a cultivar, named in the prices', async () => {
    const PRICED = { ...CONTRACT, prices: [{ id: 2, valid_from: '2026-10-01', kind: 'premium', category: '', premium: 'cultivar', cultivar_id: 2, unit_price: '0.1000' }] }
    const { writes } = server([
      [/^POST \/purchases\/contracts\/$/, [{ ...CONTRACT, id: 5, number_text: '2/2026', cultivar_id: 2, cultivar: 'Coratina', warnings: [] }, 201]],
      [/^POST \/purchases\/contracts\/4\/prices\/$/, [PRICED, 201]],
      ['/cultivars/', [{ id: 2, name: 'Coratina', is_active: true }, { id: 3, name: 'Ogliarola', is_active: true }]],
      ['/purchases/contracts/', page([PRICED])],
    ])
    wrap(<ContractsTab user={admin} />)
    fireEvent.click(await screen.findByTestId('contract-new'))
    let flyout = await screen.findByTestId('contract-flyout')
    fireEvent.click(within(flyout).getByTestId('contract-counterparty'))
    fireEvent.change(within(flyout).getByTestId('contract-start_date'), { target: { value: '2026-10-01' } })
    fireEvent.change(within(flyout).getByTestId('contract-end_date'), { target: { value: '2027-09-30' } })
    await waitFor(() => expect(within(flyout).getByRole('option', { name: 'Coratina' })).toBeInTheDocument())
    fireEvent.change(within(flyout).getByTestId('contract-cultivar_id'), { target: { value: '2' } })
    fireEvent.click(within(flyout).getByTestId('contract-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ counterparty_id: 7, start_date: '2026-10-01', end_date: '2027-09-30', cultivar_id: 2 })
    await waitFor(() => expect(screen.queryByTestId('contract-flyout')).toBeNull())

    fireEvent.click(screen.getByTestId('contract-open-4'))
    flyout = await screen.findByTestId('contract-flyout')
    expect(within(flyout).getByTestId('contract-prices')).toHaveTextContent('Cultivar · Coratina')
    fireEvent.change(within(flyout).getByTestId('contract-price-kind'), { target: { value: 'premium' } })
    fireEvent.change(within(flyout).getByTestId('contract-price-premium'), { target: { value: 'cultivar' } })
    fireEvent.change(within(flyout).getByTestId('contract-price-unit_price'), { target: { value: '0,1' } })
    fireEvent.click(within(flyout).getByTestId('contract-price-add'))
    expect(await within(flyout).findByTestId('contract-price-error')).toHaveTextContent('Scegli la cultivar della maggiorazione.')
    fireEvent.change(within(flyout).getByTestId('contract-price-cultivar'), { target: { value: '3' } })
    fireEvent.click(within(flyout).getByTestId('contract-price-add'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1]).toMatchObject({ path: '/purchases/contracts/4/prices/', body: { kind: 'premium', premium: 'cultivar', cultivar_id: 3, unit_price: '0.1' } })
  })
})

describe('the voids of the bulk oil and of the documents', () => {
  it('voids an oil purchase with its reason', async () => {
    const { writes } = server([
      [/^POST \/purchases\/oil-purchases\/3\/void\/$/, { id: 3, voided_at: '2026-11-27T10:00:00+01:00' }],
      ['/purchases/oil-purchases/', page([{ id: 3, source: 'supplier', supplier: SUPPLIER, tank_code: 'P1', kg: '500.00', category: 'evo',
        origin_code: '', unit_price: '6.5000', amount: '3250.00', purchased_at: '2026-11-20T09:00:00+01:00', voided_at: null }])],
    ])
    wrap(<OilPurchasesTab user={office} />)
    fireEvent.click(await screen.findByTestId('oil-purchase-void-3'))
    const modal = await screen.findByTestId('oil-purchase-void-modal')
    fireEvent.change(within(modal).getByTestId('oil-purchase-void-reason'), { target: { value: REASON } })
    fireEvent.click(within(modal).getByTestId('oil-purchase-void-confirm'))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/purchases/oil-purchases/3/void/', body: { reason: REASON } }]))
    await findToast('Acquisto #3 stornato', 'green')
  })

  it('voids a bulk sale with its reason', async () => {
    const { writes } = server([
      [/^POST \/purchases\/bulk-sales\/8\/void\/$/, { ...SALE, voided_at: '2026-11-27T10:00:00+01:00' }],
      ['/purchases/bulk-sales/', page([SALE])],
    ])
    wrap(<BulkSalesTab user={office} />)
    fireEvent.click(await screen.findByTestId('bulk-sale-void-8'))
    const modal = await screen.findByTestId('bulk-sale-void-modal')
    fireEvent.change(within(modal).getByTestId('bulk-sale-void-reason'), { target: { value: REASON } })
    fireEvent.click(within(modal).getByTestId('bulk-sale-void-confirm'))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/purchases/bulk-sales/8/void/', body: { reason: REASON } }]))
  })

  it('says in the user\'s language why a sale with payments allocated is not voided', async () => {
    server([
      [/^POST \/purchases\/bulk-sales\/8\/void\/$/, [{ code: 'sale_paid', detail: 'La vendita ha incassi imputati: togli prima le imputazioni.' }, 409]],
      ['/purchases/bulk-sales/', page([SALE])],
    ])
    await i18n.changeLanguage('en')
    try {
      wrap(<BulkSalesTab user={office} />)
      fireEvent.click(await screen.findByTestId('bulk-sale-void-8'))
      const modal = await screen.findByTestId('bulk-sale-void-modal')
      fireEvent.change(within(modal).getByTestId('bulk-sale-void-reason'), { target: { value: REASON } })
      fireEvent.click(within(modal).getByTestId('bulk-sale-void-confirm'))
      expect(await within(modal).findByTestId('bulk-sale-void-error')).toHaveTextContent('The sale has payments allocated to it: remove the allocations first.')
    } finally {
      await i18n.changeLanguage('it')
    }
  })

  it('voids a supplier\'s document with a reason of three characters', async () => {
    const { writes } = server([
      [/^POST \/purchases\/documents\/2\/void\/$/, { id: 2, voided_at: '2026-11-27T10:00:00+01:00' }],
      ['/purchases/documents/missing/', { count: 0, results: [] }],
      ['/purchases/documents/', page([{ id: 2, supplier: SUPPLIER, document_type: 'TD01', number: 'F-12', issued_on: '2026-11-20',
        taxable_amount: '1000.00', total_amount: '1040.00', intake_ids: [], oil_purchase_ids: [], file: null, voided_at: null }])],
    ])
    wrap(<DocumentsTab user={office} />)
    fireEvent.click(await screen.findByTestId('document-void-2'))
    const modal = await screen.findByTestId('document-void-modal')
    fireEvent.change(within(modal).getByTestId('document-void-reason'), { target: { value: 'Dup' } })
    fireEvent.click(within(modal).getByTestId('document-void-confirm'))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/purchases/documents/2/void/', body: { reason: 'Dup' } }]))
  })
})

describe('the day of an oil purchase', () => {
  it('sends the day and time of the purchase when given, and puts its refusal under the field', async () => {
    let attempt = 0
    const { writes } = server([
      [/^POST \/purchases\/oil-purchases\/$/, () => {
        attempt += 1
        return attempt === 1 ? [{ code: 'date_in_future', detail: 'La data non può essere futura (purchased_at).', field: 'purchased_at' }, 400]
          : [{ id: 3, kg: '500.00', result_warnings: [] }, 201]
      }],
      ['/storage-tanks/', page([{ id: 5, code: 'P1', name: 'Botte 1' }])],
      ['/purchases/contracts/', page([])],
      ['/purchases/oil-purchases/', page([])],
    ])
    wrap(<OilPurchasesTab user={office} />)
    fireEvent.click(await screen.findByTestId('oil-purchase-new'))
    const flyout = await screen.findByTestId('oil-purchase-flyout')
    fireEvent.click(within(flyout).getByTestId('oil-purchase-supplier'))
    await waitFor(() => expect(within(flyout).getByRole('option', { name: 'P1 · Botte 1' })).toBeInTheDocument())
    fireEvent.change(within(flyout).getByTestId('oil-purchase-tank'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('oil-purchase-kg'), { target: { value: '500' } })
    fireEvent.change(within(flyout).getByTestId('oil-purchase-purchased-at'), { target: { value: '2026-11-20T09:30' } })
    fireEvent.click(within(flyout).getByTestId('oil-purchase-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ source: 'supplier', supplier_id: 7, tank_id: 5, kg: '500', purchased_at: '2026-11-20T09:30' })
    const day = within(flyout).getByTestId('oil-purchase-purchased-at')
    await waitFor(() => expect(day).toHaveAttribute('aria-invalid', 'true'))
    expect(within(flyout).getByText('La data non può essere futura.')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('oil-purchase-error')).toBeNull()
    fireEvent.click(within(flyout).getByTestId('oil-purchase-save'))
    await waitFor(() => expect(screen.queryByTestId('oil-purchase-flyout')).toBeNull())
    expect(writes[1].body.purchased_at).toBe('2026-11-20T09:30')
  })
})

describe('the trade rules of a bulk sale', () => {
  const fill = async () => {
    fireEvent.click(await screen.findByTestId('bulk-sale-new'))
    const flyout = await screen.findByTestId('bulk-sale-flyout')
    fireEvent.click(within(flyout).getByTestId('bulk-sale-buyer'))
    await waitFor(() => expect(within(flyout).getByRole('option', { name: 'P1' })).toBeInTheDocument())
    fireEvent.change(within(flyout).getByTestId('bulk-sale-line-0-tank'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('bulk-sale-line-0-kg'), { target: { value: '100' } })
    return flyout
  }
  const routes = (answer) => [[/^POST \/purchases\/bulk-sales\/$/, answer], ['/storage-tanks/', page([{ id: 5, code: 'P1', name: '' }])],
    ['/purchases/contracts/', page([])], ['/purchases/bulk-sales/', page([])]]

  it('puts the refusal of a final consumer under the buyer, not on the form', async () => {
    server(routes([{ code: 'bulk_to_consumer_forbidden', detail: 'x', customer_id: 7, field: 'buyer_id' }, 409]))
    wrap(<BulkSalesTab user={office} />)
    const flyout = await fill()
    fireEvent.click(within(flyout).getByTestId('bulk-sale-save'))
    expect(await within(flyout).findByTestId('bulk-sale-buyer-field-error')).toHaveTextContent("È un consumatore finale: l'olio sfuso non gli si vende.")
    expect(within(flyout).queryByTestId('bulk-sale-error')).toBeNull()
  })

  it('confirms with a reason a buyer that is not an oil operator', async () => {
    let attempt = 0
    const { writes } = server(routes(() => {
      attempt += 1
      return attempt === 1 ? [{ code: 'confirmation_required', detail: 'x', warnings: [{ code: 'bulk_buyer_not_oil_operator', severity: 'warning', confirm: true,
        customer_id: 7 }] }, 409] : [{ ...SALE, result_warnings: [] }, 201]
    }))
    wrap(<BulkSalesTab user={office} />)
    const flyout = await fill()
    fireEvent.click(within(flyout).getByTestId('bulk-sale-save'))
    expect(await within(flyout).findByTestId('bulk-sale-confirm-bulk_buyer_not_oil_operator')).toHaveTextContent("L'acquirente non risulta un operatore dell'olio")
    fireEvent.change(within(flyout).getByTestId('bulk-sale-confirm-reason'), { target: { value: 'Rivenditore con deposito proprio' } })
    await clickArmed(within(flyout).getByTestId('bulk-sale-save'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body).toMatchObject({ acknowledge: ['bulk_buyer_not_oil_operator'], reason: 'Rivenditore con deposito proprio' })
  })

  it('asked again after a confirmation, sends the new warning only from the armed button, never from Enter or a double-click', async () => {
    const answers = [
      [{ code: 'confirmation_required', detail: 'x', warnings: [{ code: 'bulk_buyer_not_oil_operator', severity: 'warning', confirm: true, customer_id: 7 }] }, 409],
      [{ code: 'confirmation_required', detail: 'x', warnings: [{ code: 'bulk_buyer_not_oil_operator', severity: 'warning', confirm: true, customer_id: 7 },
        { code: 'category_unclassified_sale', severity: 'warning', confirm: true }] }, 409],
    ]
    const { writes } = server(routes(() => answers.shift() ?? [{ ...SALE, result_warnings: [] }, 201]))
    wrap(<BulkSalesTab user={office} />)
    const flyout = await fill()
    fireEvent.click(within(flyout).getByTestId('bulk-sale-save'))
    fireEvent.change(await within(flyout).findByTestId('bulk-sale-confirm-reason'), { target: { value: 'Rivenditore con deposito proprio' } })
    const save = within(flyout).getByTestId('bulk-sale-save')
    await clickArmed(save)
    // the reason typed for the first question is still valid: only the guard keeps the second one from going
    await within(flyout).findByTestId('bulk-sale-confirm-category_unclassified_sale')
    const notice = within(flyout).getByRole('group', { name: 'Avvisi da confermare' })
    expect(notice).toHaveFocus()
    expectNoSubmit(save)
    fireEvent.click(save) // the second half of a double-click on «Conferma e registra»
    fireEvent.submit(within(flyout).getByTestId('bulk-sale-notes').closest('form')) // an Enter in a field
    await waitFor(() => expect(save).toBeEnabled(), { timeout: 2000 })
    expect(writes).toHaveLength(2)
    fireEvent.click(save)
    await waitFor(() => expect(writes).toHaveLength(3))
    expect(writes.map((write) => write.body.acknowledge)).toEqual([undefined, ['bulk_buyer_not_oil_operator'], ['bulk_buyer_not_oil_operator', 'category_unclassified_sale']])
  })

  it('suggests an external invoice for a buyer abroad, recorded among the fiscal documents', async () => {
    server(routes([{ ...SALE, result_warnings: [{ code: 'invoice_suggestion', severity: 'info', policy: 'ask', document_type: 'external_invoice',
      td01_due: null, td24_due: null }] }, 201]))
    wrap(<BulkSalesTab user={office} />)
    const flyout = await fill()
    fireEvent.change(within(flyout).getByTestId('bulk-sale-line-0-price'), { target: { value: '6,5' } })
    fireEvent.change(within(flyout).getByTestId('bulk-sale-line-0-vat'), { target: { value: '0' } })
    fireEvent.change(within(flyout).getByTestId('bulk-sale-line-0-nature'), { target: { value: 'N3.2' } })
    fireEvent.click(within(flyout).getByTestId('bulk-sale-save'))
    expect(await screen.findByTestId('bulk-sale-suggestion-type')).toHaveTextContent('Fattura esterna (emessa fuori dal gestionale)')
    expect(screen.getByTestId('bulk-sale-suggestion-external')).toHaveTextContent('Documenti fiscali › Nuovo documento')
    expect(screen.getByTestId('bulk-sale-suggestion')).not.toHaveTextContent('TD01 entro')
  })
})

describe('one write per double click', () => {
  it('sends a bulk sale once while its answer is awaited', async () => {
    let answer
    const { writes } = server([
      [/^POST \/purchases\/bulk-sales\/$/, () => new Promise((resolve) => { answer = resolve })],
      ['/storage-tanks/', page([{ id: 5, code: 'P1', name: '' }])],
      ['/purchases/contracts/', page([])],
      ['/purchases/bulk-sales/', page([])],
    ])
    wrap(<BulkSalesTab user={office} />)
    fireEvent.click(await screen.findByTestId('bulk-sale-new'))
    const flyout = await screen.findByTestId('bulk-sale-flyout')
    fireEvent.click(within(flyout).getByTestId('bulk-sale-destination-own_site'))
    await waitFor(() => expect(within(flyout).getByRole('option', { name: 'P1' })).toBeInTheDocument())
    fireEvent.change(within(flyout).getByTestId('bulk-sale-line-0-tank'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('bulk-sale-line-0-kg'), { target: { value: '100' } })
    const save = within(flyout).getByTestId('bulk-sale-save')
    fireEvent.click(save)
    fireEvent.click(save)
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ destination: 'own_site', lines: [{ tank_id: 5, kg: '100' }] })
    answer(response({ ...SALE, destination: 'own_site', result_warnings: [] }, 201))
    await waitFor(() => expect(screen.queryByTestId('bulk-sale-flyout')).toBeNull())
    expect(writes).toHaveLength(1)
  })
})
