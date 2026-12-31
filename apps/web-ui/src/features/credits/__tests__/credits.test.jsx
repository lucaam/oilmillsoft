import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react'
import { renderUi } from '../../../test/renderUi'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { notifications } from '@mantine/notifications'

const toasts = []
vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import CreditBadge from '../CreditBadge'
import CreditsPolicyPanel from '../CreditsPolicyPanel'
import CustomerAccountPanel, { customerAccountTab } from '../CustomerAccountPanel'
import PaymentFlyout from '../PaymentFlyout'
import { ReasonModal } from '../../../ui'
import RecordPaymentButton from '../RecordPaymentButton'
import usePickupGuard from '../usePickupGuard'
import { oilAmount, parseAmount, sumAmounts } from '../creditsApi'
import { ConnectivityProvider } from '../../../offline/ConnectivityProvider'
import { resetNetworkForTests } from '../../../offline/network'

// WP-PAG+ADM-5 (amministrazione-sian-pacchetti.md §5.5, fase-2-pagamenti-e-limiti.md §2.8): the
// credit slots of weighings, queue and customers, the payment flyout and the policy panel.
const wrap = (node) => renderUi(node)
const office = { role: 'office' }
const admin = { role: 'admin' }
const tablet = { role: 'tablet' }
const overdue = { state: 'overdue', residual: '228.52', overdue_days: 12 }
const customer = { id: 7, customer_number: 'F2PAG01', full_name: 'Fase Collaudo A' }
const collected = { id: 3, queue_number: 41, status: 'collected', customer, customer_credit: overdue }

const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const credit = { id: 11, ticket_id: 3, queue_number: 41, customer_id: 7, campaign: { id: 1, label: '2026/27' }, amount_due: '228.52', allocated: '0.00',
  residual: '228.52', is_provisional: true, status: 'open', due_date: '2026-11-10', terms_days: 0, terms_basis: 'private', agreement_note: '',
  overdue_days: 9, created_at: '2026-11-10T10:00:00+01:00', settled_at: null, documents: [] }
const account = (overrides = {}) => ({
  customer: { ...customer, is_member: false }, campaign: null, campaigns: [{ id: 1, label: '2026/27' }],
  totals: { charged: '228.52', paid: '0.00', residual: '228.52', overdue: '228.52', advances: '0.00' },
  credits: [credit], payments: [], terms: { payment_terms_days: null, payment_terms_agreement: '', vat_regime: 'unknown', b2b: false, kind: 'person' },
  ...overrides,
})
const policy = { payment_terms_b2b_days: 30, payment_terms_private_days: 0, member_due_rule: 'campaign_end', member_payment_terms_days: null,
  pickup_open_balance_policy: 'warn', cash_split_window_days: 7, payment_document_policy: 'require', reconciliation_close_roles: 'admins',
  reconciliation_item_policies: { PAYMENT_WITHOUT_DOCUMENT: 'warn', DOCUMENT_UNMATCHED: 'warn' }, reconciliation_reminder_days: 3,
  document_unmatched_grace_days: 7, item_codes: ['PAYMENT_WITHOUT_DOCUMENT', 'DOCUMENT_UNMATCHED'], updated_at: null }

// a fetch that answers by path; `writes` collects the non-GET requests with their JSON body
function server(routes) {
  const writes = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path, body: init.body ? JSON.parse(init.body) : null, headers: init.headers })
    for (const [pattern, answer] of routes) {
      if ((typeof pattern === 'string' ? path.startsWith(pattern) : pattern.test(`${method} ${path}`))) {
        const value = typeof answer === 'function' ? answer({ method, path, init }) : answer
        return Array.isArray(value) ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, writes }
}

afterEach(() => {
  toasts.length = 0
  // the toasts live in Mantine's store, which outlives a test
  notifications.clean()
})

describe('credit helpers', () => {
  it('parse and add amounts at the cent, never with floats', () => {
    expect(parseAmount('27')).toBe('27.00')
    expect(parseAmount('12,5')).toBe('12.50')
    expect(parseAmount('0')).toBeNull()
    expect(parseAmount('1.005')).toBeNull()
    expect(parseAmount('-3')).toBeNull()
    expect(sumAmounts(['0.10', '0.20'])).toBe('0.30')
    expect(oilAmount('12.50', '9.80')).toBe('122.50')
  })
})

describe('CreditBadge', () => {
  it('shows overdue and open credits to the office only', () => {
    const { rerender, container } = wrap(<CreditBadge credit={overdue} user={office} context="weighing" />)
    expect(screen.getByTestId('weighing-credit-badge')).toHaveTextContent('Scaduto da 12 gg')
    rerender(<CreditBadge credit={{ state: 'open', residual: '27.00', overdue_days: 0 }} user={office} context="queue" />)
    expect(screen.getByTestId('queue-credit-badge')).toHaveTextContent('Aperto')
    rerender(<CreditBadge credit={overdue} user={tablet} context="weighing" />)
    expect(container).toBeEmptyDOMElement()
    rerender(<CreditBadge credit={null} user={office} context="weighing" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('reads the account in the customer flyout', async () => {
    const { fetchMock } = server([['/customers/7/account/', account()]])
    wrap(<CreditBadge customer={customer} user={office} context="customer" />)
    expect(await screen.findByTestId('customer-credit-badge')).toHaveTextContent('Scaduto da 9 gg')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('RecordPaymentButton and the account tab', () => {
  it('appear for the office on collected partite with a residual', () => {
    const { container, rerender } = wrap(<RecordPaymentButton ticket={collected} user={tablet} onChanged={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
    for (const ticket of [{ ...collected, status: 'completed' }, { ...collected, customer_credit: null }]) {
      rerender(<RecordPaymentButton ticket={ticket} user={office} onChanged={vi.fn()} />)
      expect(container).toBeEmptyDOMElement()
    }
    rerender(<RecordPaymentButton ticket={collected} user={office} onChanged={vi.fn()} />)
    expect(screen.getByTestId('credits-record-payment')).toHaveTextContent('Registra incasso')
    expect(customerAccountTab({ user: office, customer })).toEqual({ id: 'account', labelKey: 'credits.account_tab', 'data-test-subj': 'credits-account-tab' })
    expect(customerAccountTab({ user: tablet, customer })).toBeNull()
  })

  it('the account panel shows the totals and voids only for administrators', async () => {
    const payment = { id: 5, customer_id: 7, received_on: '2026-11-18', amount: '50.00', method: 'cash', fiscal_document: null, has_document: false,
      document_pending_reason: 'Registratore guasto oggi', recorded_by_username: 'office', voided_at: null, allocated: '0.00', unallocated: '50.00', allocations: [] }
    server([['/customers/7/account/', account({ payments: [payment] })]])
    const { rerender } = wrap(<CustomerAccountPanel customer={customer} user={office} onChanged={vi.fn()} />)
    expect(await screen.findByTestId('credits-account-residual')).toHaveTextContent('228,52')
    expect(screen.getByTestId('credits-account-link-document-5')).toBeInTheDocument()
    expect(screen.getByTestId('credits-account-allocate-5')).toBeInTheDocument()
    expect(screen.queryByTestId('credits-account-void-5')).toBeNull()
    expect(screen.queryByTestId('credits-agree-due-11')).toBeNull()
    rerender(<CustomerAccountPanel customer={customer} user={admin} onChanged={vi.fn()} />)
    expect(await screen.findByTestId('credits-account-void-5')).toBeInTheDocument()
    expect(screen.getByTestId('credits-agree-due-11')).toBeInTheDocument()
  })
})

describe('the money writes of the account panel carry an Idempotency-Key', () => {
  it('sends one with the agreed due date and with the payment terms', async () => {
    const { writes } = server([
      ['/customers/7/account/', account()],
      [/^PATCH \/credits\/11\/$/, { ...credit, due_date: '2026-12-15' }],
      [/^PATCH \/customers\/7\/payment-terms\/$/, { payment_terms_days: 60 }],
    ])
    wrap(<CustomerAccountPanel customer={customer} user={admin} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByTestId('credits-agree-due-11'))
    fireEvent.change(screen.getByTestId('credits-due-date'), { target: { value: '2026-12-15' } })
    fireEvent.change(screen.getByTestId('credits-due-reason'), { target: { value: 'Accordo telefonico con il cliente' } })
    fireEvent.click(screen.getByTestId('credits-due-confirm'))
    await waitFor(() => expect(writes.map((write) => `${write.method} ${write.path}`)).toContain('PATCH /credits/11/'))
    fireEvent.change(await screen.findByTestId('credits-terms-days'), { target: { value: '60' } })
    fireEvent.click(screen.getByTestId('credits-terms-save'))
    await waitFor(() => expect(writes.map((write) => `${write.method} ${write.path}`)).toContain('PATCH /customers/7/payment-terms/'))
    for (const write of writes) expect(write.headers?.['Idempotency-Key'], write.path).toMatch(/^[0-9a-f-]{36}$/)
    expect(writes.find((write) => write.path === '/credits/11/').body).toEqual({ due_date: '2026-12-15', agreement_note: 'Accordo telefonico con il cliente' })
  })
})

describe('the agreed due date of a credit', () => {
  const openDueModal = async () => {
    wrap(<CustomerAccountPanel customer={customer} user={admin} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByTestId('credits-agree-due-11'))
    return screen.findByTestId('credits-due-modal')
  }
  const patches = (writes) => writes.filter((write) => write.method === 'PATCH').map((write) => write.body)

  it("starts from the credit's due date, sends nothing with a reason too short or without a date, then saves", async () => {
    const { writes } = server([['/customers/7/account/', account()], [/^PATCH \/credits\/11\/$/, { ...credit, due_date: '2026-12-15' }]])
    await openDueModal()
    expect(screen.getByTestId('credits-due-date')).toHaveValue('2026-11-10')
    fireEvent.change(screen.getByTestId('credits-due-reason'), { target: { value: 'ok' } })
    fireEvent.click(screen.getByTestId('credits-due-confirm'))
    fireEvent.change(screen.getByTestId('credits-due-reason'), { target: { value: 'Accordo telefonico' } })
    fireEvent.change(screen.getByTestId('credits-due-date'), { target: { value: '' } })
    fireEvent.click(screen.getByTestId('credits-due-confirm'))
    expect(screen.getByTestId('credits-due-modal')).toBeInTheDocument()
    // without a date the field says so: never a confirm that does nothing
    expect(screen.getByTestId('credits-due-date')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByTestId('credits-due-modal')).toHaveTextContent('Indica la nuova scadenza.')
    fireEvent.change(screen.getByTestId('credits-due-date'), { target: { value: '2026-12-15' } })
    fireEvent.click(screen.getByTestId('credits-due-confirm'))
    expect(await screen.findByText('Scadenza concordata')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('credits-due-modal')).toBeNull())
    expect(patches(writes)).toEqual([{ due_date: '2026-12-15', agreement_note: 'Accordo telefonico' }])
  })

  it("shows the server's refusal in the modal, which stays open", async () => {
    server([
      ['/customers/7/account/', account()],
      [/^PATCH \/credits\/11\/$/, [{ code: 'due_before_ticket', detail: 'La scadenza non può precedere la partita.' }, 400]],
    ])
    await openDueModal()
    fireEvent.change(screen.getByTestId('credits-due-reason'), { target: { value: 'Accordo telefonico' } })
    fireEvent.click(screen.getByTestId('credits-due-confirm'))
    expect(await screen.findByTestId('credits-due-error')).toHaveTextContent('La scadenza non può precedere la partita.')
    expect(screen.getByTestId('credits-due-modal')).toBeInTheDocument()
  })

  it('sends one PATCH when the confirmation is clicked again while it is saving', async () => {
    let answer
    const writes = []
    vi.stubGlobal('fetch', vi.fn((url, init = {}) => {
      const path = String(url).replace(/^.*\/api\/v1/, '')
      if ((init.method || 'GET') === 'GET') return Promise.resolve(response(account()))
      writes.push(`${init.method} ${path}`)
      return new Promise((resolve) => { answer = () => resolve(response({ ...credit, due_date: '2026-11-10' })) })
    }))
    await openDueModal()
    fireEvent.change(screen.getByTestId('credits-due-reason'), { target: { value: 'Accordo telefonico' } })
    fireEvent.click(screen.getByTestId('credits-due-confirm'))
    await waitFor(() => expect(writes).toEqual(['PATCH /credits/11/']))
    fireEvent.click(screen.getByTestId('credits-due-confirm'))
    await act(async () => answer())
    await waitFor(() => expect(screen.queryByTestId('credits-due-modal')).toBeNull())
    expect(writes).toEqual(['PATCH /credits/11/'])
  })
})

describe('the allocation of an advance to a partita the user chooses', () => {
  const later = { ...credit, id: 12, ticket_id: 4, queue_number: 52, residual: '30.00', amount_due: '30.00', due_date: '2026-12-20', overdue_days: 0,
    created_at: '2026-12-01T10:00:00+01:00' }
  const advance = { id: 5, customer_id: 7, received_on: '2026-12-18', amount: '50.00', method: 'pos', has_document: true, voided_at: null,
    fiscal_document: { id: 9, kind: 'commercial', number: '0012-0001', issued_on: '2026-12-18', amount: '50.00', voided: false },
    recorded_by_username: 'office', allocated: '0.00', unallocated: '50.00', allocations: [] }
  const panel = () => wrap(<CustomerAccountPanel customer={customer} user={office} onChanged={vi.fn()} />)

  it('proposes the oldest credit with what fits, and sends the partita and the amount chosen', async () => {
    const { fetchMock, writes } = server([
      [/^POST \/payments\/5\/allocations\/$/, [{ ...advance, allocation_ids: [80] }, 201]],
      ['/customers/7/account/', account({ credits: [later, credit], payments: [advance] })],
    ])
    panel()
    fireEvent.click(await screen.findByTestId('credits-account-allocate-5'))
    expect(await screen.findByTestId('credits-allocate-modal')).toHaveTextContent("Imputa l'acconto di 50,00 €")
    expect(screen.getByTestId('credits-allocate-credit')).toHaveValue('11') // due 2026-11-10, before 12's 2026-12-20
    expect(screen.getByTestId('credits-allocate-amount')).toHaveValue('50,00')
    fireEvent.change(screen.getByTestId('credits-allocate-credit'), { target: { value: '12' } })
    expect(screen.getByTestId('credits-allocate-amount')).toHaveValue('30,00') // the residual of 52 is smaller
    fireEvent.change(screen.getByTestId('credits-allocate-amount'), { target: { value: '20' } })
    expect(writes).toEqual([])
    fireEvent.click(screen.getByTestId('credits-allocate-confirm'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/payments/5/allocations/', body: { credit_id: 12, amount: '20.00' } })
    expect(writes[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(await screen.findByTestId('toast')).toHaveTextContent('Acconto imputato')
    await waitFor(() => expect(screen.queryByTestId('credits-allocate-modal')).toBeNull())
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/customers/7/account/'))).toHaveLength(2))
  })

  it('refuses more than the residual before any request, and says the refusal of the server', async () => {
    const { writes } = server([
      [/^POST \/payments\/5\/allocations\/$/, [{ detail: 'Contanti', code: 'cash_limit', limit: '5000.00' }, 400]],
      ['/customers/7/account/', account({ credits: [credit, later], payments: [advance] })],
    ])
    panel()
    fireEvent.click(await screen.findByTestId('credits-account-allocate-5'))
    fireEvent.change(await screen.findByTestId('credits-allocate-credit'), { target: { value: '12' } })
    fireEvent.change(screen.getByTestId('credits-allocate-amount'), { target: { value: '40' } })
    fireEvent.click(screen.getByTestId('credits-allocate-confirm'))
    expect(await screen.findByTestId('credits-allocate-error')).toHaveTextContent('Al massimo 30,00 €')
    expect(writes).toEqual([])
    fireEvent.change(screen.getByTestId('credits-allocate-amount'), { target: { value: '30' } })
    fireEvent.click(screen.getByTestId('credits-allocate-confirm'))
    expect(await screen.findByTestId('credits-allocate-error')).toHaveTextContent('5000,00')
    expect(screen.getByTestId('credits-allocate-modal')).toBeInTheDocument()
  })
})

describe('a recorded document linked from the credit', () => {
  const doc = (fields) => ({ kind: 'invoice', other_kind: '', number: 'FT 1', rt_serial: '', issued_on: '2026-12-10', amount: '104.00', linked_amount: '0.00',
    voided: false, linkable: true, einvoice_id: null, customer_id: 7, ...fields })
  const linkedCredit = { ...credit, documents: [{ link_id: 90, amount: '20.00', id: 9, kind: 'commercial', number: '0012-0001', issued_on: '2026-11-18', voided: false }] }
  const documents = { count: 5, page: 1, page_size: 200, results: [
    doc({ id: 9, kind: 'commercial', number: '0012-0001' }), // already linked to this partita
    doc({ id: 20, number: 'A/5', einvoice_id: 5 }), // an e-invoice keeps the partite it bills
    doc({ id: 21, number: 'NC 1', linkable: false }), // a credit note certifies nothing
    doc({ id: 22, number: 'FT 22', linked_amount: '4.00' }),
    doc({ id: 23, number: 'FT 23', amount: '50.00', linked_amount: '50.00' }), // nothing left to link
  ] }
  const panel = () => wrap(<CustomerAccountPanel customer={customer} user={office} onChanged={vi.fn()} />)

  it('offers only the documents with an amount left, and links one with the amount chosen', async () => {
    const { fetchMock, writes } = server([
      [/^POST \/fiscal-documents\/22\/credits\/$/, [{ ...documents.results[3], linked_amount: '64.00', link_id: 95 }, 201]],
      [/^GET \/fiscal-documents\/\?for_customer=7/, documents],
      ['/customers/7/account/', account({ credits: [linkedCredit] })],
    ])
    panel()
    fireEvent.click(await screen.findByTestId('credits-account-link-existing-11'))
    const modal = await screen.findByTestId('credits-link-existing-modal')
    expect(modal).toHaveTextContent('Collega un documento alla partita 41')
    const select = await screen.findByTestId('credits-link-existing-document')
    expect([...select.querySelectorAll('option')].map((option) => option.value)).toEqual(['22'])
    expect(select).toHaveTextContent('da collegare 100,00 €')
    expect(screen.getByTestId('credits-link-existing-amount')).toHaveValue('100,00')
    fireEvent.change(screen.getByTestId('credits-link-existing-amount'), { target: { value: '101' } })
    fireEvent.click(screen.getByTestId('credits-link-existing-confirm'))
    expect(await screen.findByTestId('credits-link-existing-error')).toHaveTextContent('Al massimo 100,00 €')
    expect(writes).toEqual([])
    fireEvent.change(screen.getByTestId('credits-link-existing-amount'), { target: { value: '60' } })
    fireEvent.click(screen.getByTestId('credits-link-existing-confirm'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/fiscal-documents/22/credits/', body: { credit_id: 11, amount: '60.00' } })
    expect(writes[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(await screen.findByTestId('toast')).toHaveTextContent('Documento collegato alla partita')
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/customers/7/account/'))).toHaveLength(2))
  })

  it('says when no document is left to link, and the refusal of the server', async () => {
    server([[/^GET \/fiscal-documents\/\?for_customer=7/, { ...documents, results: documents.results.filter((item) => item.id !== 22) }],
      ['/customers/7/account/', account({ credits: [linkedCredit] })]])
    const { unmount } = panel()
    fireEvent.click(await screen.findByTestId('credits-account-link-existing-11'))
    expect(await screen.findByTestId('credits-link-existing-empty')).toHaveTextContent('Nessun documento del cliente')
    expect(screen.queryByTestId('credits-link-existing-confirm')).toBeNull()
    unmount()
    server([
      [/^POST \/fiscal-documents\/22\/credits\/$/, [{ detail: '', code: 'link_exceeds_document', available: '10.00' }, 400]],
      [/^GET \/fiscal-documents\/\?for_customer=7/, documents],
      ['/customers/7/account/', account({ credits: [linkedCredit] })],
    ])
    panel()
    fireEvent.click(await screen.findByTestId('credits-account-link-existing-11'))
    fireEvent.click(await screen.findByTestId('credits-link-existing-confirm'))
    expect(await screen.findByTestId('credits-link-existing-error')).toHaveTextContent("I collegamenti superano l'importo del documento.")
    expect(screen.getByTestId('credits-link-existing-modal')).toBeInTheDocument()
  })
})

describe('the undo of an allocation and of a document link', () => {
  const allocated = { id: 5, customer_id: 7, received_on: '2026-11-18', amount: '20.00', method: 'pos', has_document: true, voided_at: null,
    fiscal_document: { id: 9, kind: 'commercial', number: '0012-0001', issued_on: '2026-11-18', amount: '20.00', voided: false },
    recorded_by_username: 'office', allocated: '20.00', unallocated: '0.00',
    allocations: [{ id: 70, payment_id: 5, credit_id: 11, ticket_id: 3, queue_number: 41, bulk_sale_id: null, amount: '20.00' }] }
  const linked = { ...credit, documents: [{ link_id: 90, amount: '20.00', id: 9, kind: 'commercial', number: '0012-0001', issued_on: '2026-11-18', voided: false }] }

  it('removes an allocation after the confirmation, with a key, and reads the account again', async () => {
    const { fetchMock, writes } = server([
      [/^DELETE \/payments\/5\/allocations\/70\/$/, { ...allocated, allocations: [], unallocated: '20.00' }],
      ['/customers/7/account/', account({ credits: [linked], payments: [allocated] })],
    ])
    wrap(<CustomerAccountPanel customer={customer} user={office} onChanged={vi.fn()} />)
    expect(await screen.findByTestId('credits-account-payment-5')).toHaveTextContent('Partita 41 · 20,00')
    fireEvent.click(screen.getByTestId('credits-account-unallocate-70'))
    expect(await screen.findByTestId('credits-unallocate-modal')).toHaveTextContent('Togliere 20,00 € dalla partita 41?')
    expect(writes).toEqual([])
    fireEvent.click(screen.getByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'DELETE', path: '/payments/5/allocations/70/' })
    expect(writes[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(await screen.findByTestId('toast')).toHaveTextContent('Imputazione tolta')
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/customers/7/account/'))).toHaveLength(2))
  })

  it('names the bulk oil sale of an allocation to it, not a partita', async () => {
    const toSale = { ...allocated, allocations: [{ id: 71, payment_id: 5, credit_id: null, ticket_id: null, queue_number: null, bulk_sale_id: 8, amount: '20.00' }] }
    server([['/customers/7/account/', account({ credits: [], payments: [toSale] })]])
    wrap(<CustomerAccountPanel customer={customer} user={office} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByTestId('credits-account-unallocate-71'))
    expect(await screen.findByTestId('credits-unallocate-modal')).toHaveTextContent('Togliere 20,00 € dalla vendita di sfuso n. 8?')
  })

  it('offers the allocation of an advance without an open partita: a bulk oil sale may take it', async () => {
    const advance = { ...allocated, allocated: '0.00', unallocated: '20.00', allocations: [] }
    server([['/customers/7/account/', account({ credits: [], payments: [advance] })]])
    wrap(<CustomerAccountPanel customer={customer} user={office} onChanged={vi.fn()} />)
    expect(await screen.findByTestId('credits-account-allocate-5')).toBeInTheDocument()
  })

  it('unlinks a document from the partita, and says a refusal', async () => {
    const { writes } = server([
      [/^DELETE \/fiscal-documents\/9\/credits\/90\/$/, [{ detail: '', code: 'einvoice_links_immutable' }, 409]],
      ['/customers/7/account/', account({ credits: [linked], payments: [] })],
    ])
    wrap(<CustomerAccountPanel customer={customer} user={office} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByTestId('credits-account-unlink-90'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(writes).toEqual([expect.objectContaining({ method: 'DELETE', path: '/fiscal-documents/9/credits/90/' })]))
    const toast = await screen.findByTestId('toast')
    expect(toast).toHaveAttribute('data-toast-color', 'red')
    expect(toast).toHaveTextContent('nota di credito')
  })
})

describe('the summaries sent about a credit', () => {
  it('lists when, how and with which outcome, without text or contact', async () => {
    server([
      ['/credits/11/reminders/', { credit_id: 11, results: [
        { id: 3, ticket_id: 3, channel: 'email', language: 'it', status: 'sent', error_code: '', created_at: '2026-11-20T09:15:00+01:00', sent_at: '2026-11-20T09:15:05+01:00', requested_by_username: 'e2e.office' },
        { id: 4, ticket_id: 3, channel: 'sms', language: 'it', status: 'failed', error_code: 'no_contact', created_at: '2026-11-22T10:00:00+01:00', sent_at: null, requested_by_username: 'e2e.office' },
      ] }],
      ['/customers/7/account/', account()],
    ])
    wrap(<CustomerAccountPanel customer={customer} user={office} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByTestId('credits-account-reminders-11'))
    const modal = await screen.findByTestId('credits-reminders-modal')
    expect(modal).toHaveTextContent('Riepiloghi della partita 41')
    expect(await screen.findByTestId('credits-reminder-3')).toHaveTextContent('Email')
    expect(screen.getByTestId('credits-reminder-3')).toHaveTextContent('inviato')
    expect(screen.getByTestId('credits-reminder-4')).toHaveTextContent('Manca il recapito del cliente per questo canale')
  })

  it('says when there is none, and when the read fails', async () => {
    server([['/credits/11/reminders/', { credit_id: 11, results: [] }], ['/customers/7/account/', account()]])
    const { unmount } = wrap(<CustomerAccountPanel customer={customer} user={office} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByTestId('credits-account-reminders-11'))
    expect(await screen.findByText('Nessun riepilogo inviato per questa partita.')).toBeInTheDocument()
    unmount()
    server([['/credits/11/reminders/', [{ detail: 'Errore del server' }, 500]], ['/customers/7/account/', account()]])
    wrap(<CustomerAccountPanel customer={customer} user={office} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByTestId('credits-account-reminders-11'))
    expect(await screen.findByTestId('credits-reminders-error')).toHaveTextContent('Errore del server')
  })
})

describe('usePickupGuard', () => {
  it('asks the office to confirm the open balance, with the amount', async () => {
    server([['/credits/pickup-check/3/', { ticket_id: 3, customer_id: 7, partita_amount: '228.52', partita_estimated: true, other_residual: '0.00', residual: '228.52' }]])
    const { result } = renderHook(() => usePickupGuard({ user: office }))
    let pending
    act(() => { pending = result.current.beforePickup(collected) })
    await waitFor(() => expect(result.current.element).not.toBeNull())
    wrap(result.current.element)
    expect(screen.getByTestId('pickup-open-balance-modal')).toHaveTextContent('228,52')
    fireEvent.click(screen.getByText('Ritira comunque'))
    await expect(pending).resolves.toEqual({ proceed: true })
  })

  it('lets the office cancel, and proceeds when nothing is owed or the read fails', async () => {
    server([['/credits/pickup-check/3/', { residual: '10.00', partita_amount: '10.00', other_residual: '0.00' }], ['/credits/pickup-check/4/', { residual: '0.00' }]])
    const { result } = renderHook(() => usePickupGuard({ user: office }))
    let pending
    act(() => { pending = result.current.beforePickup(collected) })
    await waitFor(() => expect(result.current.element).not.toBeNull())
    wrap(result.current.element)
    fireEvent.click(screen.getByText('Annulla'))
    await expect(pending).resolves.toEqual({ proceed: false })
    await expect(result.current.beforePickup({ id: 4 })).resolves.toEqual({ proceed: true })
    await expect(result.current.beforePickup({ id: 99 })).resolves.toEqual({ proceed: true }) // 404: never blocks
  })

  it('tells the tablet without any amount, after the pickup', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { result, rerender } = renderHook(() => usePickupGuard({ user: tablet }))
    const stable = result.current
    rerender()
    expect(result.current).toBe(stable)
    act(() => { result.current.afterPickup(collected, { status: 'collected', warnings: [{ code: 'open_balance' }] }) })
    wrap(result.current.element)
    const callout = screen.getByTestId('pickup-open-balance-callout')
    expect(callout).toHaveTextContent(/Partita 41: saldo da regolare in ufficio/)
    expect(callout.textContent).not.toMatch(/€|\d+,\d\d/)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('PaymentFlyout', () => {
  const open = async () => {
    wrap(<PaymentFlyout customer={customer} presetTicketId={3} onClose={vi.fn()} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('payment-residual')).toHaveTextContent('228,52')
  }
  const routes = (paymentAnswer) => [
    ['/customers/7/account/', account()],
    ['/admin-policy/credits/', policy],
    ['/fiscal-documents/', { count: 0, results: [] }],
    [/^POST \/payments\/$/, paymentAnswer],
  ]

  it('never saves without a fiscal document under the policy require', async () => {
    const { writes } = server(routes({}))
    await open()
    fireEvent.click(screen.getByTestId('payment-save'))
    expect(await screen.findByTestId('payment-document-required-error')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Documento commerciale'))
    fireEvent.click(screen.getByTestId('payment-save'))
    expect(await screen.findByTestId('payment-document-required-error')).toHaveTextContent('numero')
    expect(writes).toEqual([])
  })

  it('sends the reason of a document to be issued and the allocation of the partita', async () => {
    const { writes } = server(routes([{ id: 9, amount: '228.52', warnings: [{ code: 'PAYMENT_WITHOUT_DOCUMENT', severity: 'warning' }] }, 201]))
    await open()
    fireEvent.click(screen.getByLabelText('Documento da emettere'))
    expect(screen.getByTestId('payment-document-pending-callout')).toHaveTextContent('punto di riconciliazione')
    fireEvent.change(screen.getByTestId('payment-document-pending-reason'), { target: { value: 'Registratore guasto, scontrino domani' } })
    fireEvent.click(screen.getByTestId('payment-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    const [{ body, headers }] = writes
    expect(body).toMatchObject({ customer_id: 7, amount: '228.52', method: 'cash', document_pending_reason: 'Registratore guasto, scontrino domani',
      allocations: [{ credit_id: 11, amount: '228.52' }], auto_allocate: false })
    expect(body.fiscal_document).toBeUndefined()
    expect(headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    // a payment without its document is a warning, not a plain success
    const toast = await screen.findByTestId('toast')
    expect(toast).toHaveAttribute('data-toast-color', 'yellow')
    expect(toast).toHaveTextContent('228,52')
  })

  it('shows the cash limit refusal', async () => {
    server(routes([{ detail: 'Contanti', code: 'cash_limit', limit: '5000.00' }, 400]))
    await open()
    fireEvent.click(screen.getByLabelText('Documento commerciale'))
    fireEvent.change(screen.getByTestId('payment-document-number'), { target: { value: '0012-0034' } })
    fireEvent.change(screen.getByTestId('payment-amount'), { target: { value: '5000' } })
    fireEvent.click(screen.getByTestId('payment-save'))
    expect(await screen.findByTestId('payment-cash-limit-error')).toHaveTextContent('5000,00')
  })

  it('asks the confirmation of a suspected split and resends with the acknowledgement', async () => {
    let calls = 0
    const { writes } = server(routes(() => {
      calls += 1
      return calls === 1
        ? [{ detail: 'Conferma', code: 'confirmation_required', warnings: [{ code: 'cash_split_suspect', severity: 'warning', total: '5500.00', limit: '5000.00',
          window_days: 7, window_from: '2026-11-11', window_to: '2026-11-25' }] }, 409]
        : [{ id: 10, amount: '2500.00', warnings: [] }, 201]
    }))
    await open()
    fireEvent.click(screen.getByLabelText('Documento commerciale'))
    fireEvent.change(screen.getByTestId('payment-document-number'), { target: { value: '0012-0035' } })
    fireEvent.click(screen.getByTestId('payment-save'))
    // the window runs both ways around the payment's day: its dates, never "the last N days"
    expect(await screen.findByTestId('payment-confirm-callout')).toHaveTextContent('Contanti dello stesso cliente dal 11/11/26 al 25/11/26: 5500,00')
    fireEvent.change(screen.getByTestId('payment-notes'), { target: { value: 'Due partite diverse' } })
    fireEvent.click(screen.getByTestId('payment-confirm'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body).toMatchObject({ acknowledge: ['cash_split_suspect'], notes: 'Due partite diverse' })
    expect(writes[1].headers['Idempotency-Key']).not.toBe(writes[0].headers['Idempotency-Key'])
  })

  it('brings the fields of the document chosen into view, since they open below the radios', async () => {
    server(routes({}))
    const original = Element.prototype.scrollIntoView
    const scrolled = []
    Element.prototype.scrollIntoView = vi.fn(function scrollIntoView(options) { scrolled.push({ element: this, options }) })
    try {
      await open()
      expect(scrolled).toEqual([])
      fireEvent.click(screen.getByLabelText('Documento commerciale'))
      expect(scrolled).toHaveLength(1)
      expect(scrolled[0].options).toEqual({ block: 'nearest' })
      expect(scrolled[0].element).toContainElement(screen.getByTestId('payment-document-number'))
      expect(scrolled[0].element).toContainElement(screen.getByTestId('payment-document-amount'))
      fireEvent.click(screen.getByLabelText('Documento da emettere'))
      expect(scrolled).toHaveLength(2)
      expect(scrolled[1].element).toContainElement(screen.getByTestId('payment-document-pending-reason'))
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('says when the documents to link could not be read, and reads them again on retry', async () => {
    let reads = 0
    server([
      ['/customers/7/account/', account()],
      ['/admin-policy/credits/', policy],
      ['/fiscal-documents/', () => {
        reads += 1
        return reads === 1 ? [{ detail: 'Database non raggiungibile.' }, 500]
          : { count: 1, results: [{ id: 51, kind: 'invoice', number: 'FT 9', issued_on: '2026-11-12', amount: '228.52', rt_serial: '' }] }
      }],
    ])
    await open()
    fireEvent.click(screen.getByLabelText('Collega documento esistente'))
    const failure = await screen.findByTestId('payment-document-existing-error')
    expect(failure).toHaveTextContent('Impossibile leggere i documenti del cliente.')
    expect(failure).toHaveTextContent('Database non raggiungibile.')
    fireEvent.click(screen.getByTestId('payment-document-existing-error-retry'))
    await waitFor(() => expect(screen.queryByTestId('payment-document-existing-error')).toBeNull())
    fireEvent.click(screen.getByTestId('payment-document-existing'))
    expect(await screen.findByRole('option', { name: /FT 9/ })).toBeInTheDocument()
  })
})

describe('CreditsPolicyPanel', () => {
  it('saves only what changed, for administrators', async () => {
    const { writes } = server([[/^GET \/admin-policy\/credits\//, policy], [/^PATCH /, { ...policy, payment_document_policy: 'warn' }]])
    const onSaved = vi.fn()
    wrap(<CreditsPolicyPanel user={admin} onSaved={onSaved} />)
    fireEvent.change(await screen.findByTestId('policy-credits-document'), { target: { value: 'warn' } })
    fireEvent.change(screen.getByTestId('policy-recon-item-PAYMENT_WITHOUT_DOCUMENT'), { target: { value: 'block_delivery' } })
    fireEvent.click(screen.getByTestId('policy-credits-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(writes[0].body).toEqual({
      payment_document_policy: 'warn',
      reconciliation_item_policies: { PAYMENT_WITHOUT_DOCUMENT: 'block_delivery', DOCUMENT_UNMATCHED: 'warn' },
    })
  })

  it('is read-only for the office', async () => {
    server([['/admin-policy/credits/', policy]])
    wrap(<CreditsPolicyPanel user={office} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-credits-document')).toBeDisabled()
    expect(screen.queryByTestId('policy-credits-save')).toBeNull()
  })
})

// Money is never moved offline (fase-2-ux-offline.md §3.1): every action that records, voids,
// links or allocates is disabled with the reason, as stock, delivery and compliance.
describe('the money actions offline', () => {
  const offline = (node) => {
    // the browser says offline (every answer reads navigator.onLine again)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    resetNetworkForTests()
    return renderUi(<ConnectivityProvider user={{ id: 2, ...admin }}>{node}</ConnectivityProvider>)
  }
  const payment = { id: 5, customer_id: 7, received_on: '2026-11-18', amount: '50.00', method: 'cash', fiscal_document: null, has_document: false,
    document_pending_reason: 'Registratore guasto oggi', recorded_by_username: 'office', voided_at: null, allocated: '0.00', unallocated: '50.00', allocations: [] }

  it('disables recording, allocating, linking, voiding and agreeing in the account panel', async () => {
    const { writes } = server([['/customers/7/account/', account({ payments: [payment] })]])
    offline(<CustomerAccountPanel customer={customer} user={admin} onChanged={vi.fn()} />)
    expect(await screen.findByTestId('credits-account-residual')).toHaveTextContent('228,52')
    for (const subject of ['credits-account-record-payment', 'credits-account-allocate-5', 'credits-account-link-document-5', 'credits-account-void-5',
      'credits-agree-due-11', 'credits-terms-save', 'reminder-open']) {
      expect(screen.getByTestId(subject), subject).toBeDisabled()
    }
    expect(screen.getByTestId('credits-account-record-payment-offline-reason')).toHaveTextContent('Non disponibile offline')
    fireEvent.click(screen.getByTestId('credits-account-allocate-5'))
    expect(writes).toEqual([])
  })

  it('disables the payment and its confirmation, the policy save and the confirmation of a reason', async () => {
    server([['/customers/7/account/', account()], ['/admin-policy/credits/', policy], ['/fiscal-documents/', { count: 0, results: [] }]])
    const { unmount } = offline(<PaymentFlyout customer={customer} presetTicketId={3} onClose={vi.fn()} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('payment-residual')).toHaveTextContent('228,52')
    expect(screen.getByTestId('payment-save')).toBeDisabled()
    unmount()
    const policyPanel = offline(<CreditsPolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-credits-save')).toBeDisabled()
    policyPanel.unmount()
    const record = offline(<RecordPaymentButton ticket={collected} user={office} onChanged={vi.fn()} />)
    expect(screen.getByTestId('credits-record-payment')).toBeDisabled()
    record.unmount()
    // the voids, the agreed due dates and the closings of the reconciliation
    const onConfirm = vi.fn()
    offline(<ReasonModal title="Annulla" label="Motivo" minLength={5} confirmLabel="Annulla l'incasso" danger testSubj="credits-void" onConfirm={onConfirm} onClose={vi.fn()} />)
    fireEvent.change(screen.getByTestId('credits-void-reason'), { target: { value: 'Registrato due volte' } })
    expect(screen.getByTestId('credits-void-confirm')).toBeDisabled()
    expect(screen.getByTestId('credits-void-confirm-offline-reason')).toHaveTextContent('Non disponibile offline')
    expect(screen.getByTestId('credits-void-cancel')).toBeEnabled()
    fireEvent.click(screen.getByTestId('credits-void-confirm'))
    expect(onConfirm).not.toHaveBeenCalled()
  })
})
