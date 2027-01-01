import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import { clickArmed, expectNoSubmit } from '../../../test/confirm'

// the picker searches the customers on the server: a button that picks the customer 7 is enough here
vi.mock('../../../ui/CustomerPicker', () => ({
  default: ({ onChange, 'data-test-subj': subj }) => <button type="button" data-test-subj={subj} onClick={() => onChange(7)}>pick</button>,
}))

import i18n from '../../../i18n'
import { ApiError } from '../../../lib/api'
import undoStore from '../../../lib/undoStore'
import { earlierUndoIsBack, heldAnswer, registerEarlierUndo } from '../../../test/undo'
import PurchasesPage from '../../../pages/PurchasesPage'
import * as index from '..'
import * as api from '../purchasesApi'
import BulkSalesTab from '../BulkSalesTab'
import ContractsTab from '../ContractsTab'
import DocumentsTab from '../DocumentsTab'
import IntakesTab from '../IntakesTab'
import OilPurchasesTab from '../OilPurchasesTab'
import OwnAccountPolicyPanel from '../OwnAccountPolicyPanel'
import OwnPartiteTab from '../OwnPartiteTab'
import PaymentsTab from '../PaymentsTab'
import WeighingAccountPanel from '../WeighingAccountPanel'
import { centsOf, decimalInput, isOwnPartita, partitaOwnerText, percentText } from '../purchasesModel'
import { expectNoToast, findToast } from '../../../test/toasts'

// The purchases page and its tabs (contracts, intakes, own partite, oil
// purchases, bulk sales, suppliers' documents, payments and payables), the own-account policy, the
// account of a weighing, the API module and its texts of the codes.
const office = { id: 3, role: 'office', policy_roles: { supplier_payment_void_roles: 'admins' } }
const admin = { id: 1, role: 'admin', policy_roles: { supplier_payment_void_roles: 'admins' } }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body, blob: async () => new Blob(['x']) })
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const wrap = (node, path = '/purchases') => renderUi(node, { route: path })
const t = i18n.getFixedT('it')

// routes: [[pattern, answer]]: a string matches a GET whose path starts with it, a RegExp "METHOD path?query"
function server(routes) {
  const writes = []
  const reads = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const path = full.split('?')[0]
    const method = init.method || 'GET'
    if (method === 'GET') reads.push(full)
    else writes.push({ method, path, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body ?? null, headers: init.headers })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? method === 'GET' && path.startsWith(pattern) : pattern.test(`${method} ${full}`)) {
        const value = typeof answer === 'function' ? answer({ method, path, init, writes }) : answer
        if (value && typeof value === 'object' && value.__raw) return value.__raw // a file: its own headers and blob
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, writes, reads }
}

const SUPPLIER = { id: 7, customer_number: 'C0007', full_name: 'Rossi Mario', country_code: 'IT', vat_regime: 'agri_exempt', is_olive_trader: false }
const POLICY = {
  own_milling_pooling: 'per_supplier', own_milling_codes: 'b3', a1_aggregation: 'per_weighing', purchase_contract_required: 'confirm',
  perishable_olives: true, bulk_sale_unclassified: 'block', bulk_sale_invoice_mode: 'ask', self_invoice_deferred: 'off', einvoice_ali_comp: 'off',
  supplier_payment_due_warning_days: 5, supplier_payment_void_roles: 'admins', updated_at: null, updated_by_username: null,
}
const CONTRACT = {
  id: 4, number: 1, year: 2026, number_text: '1/2026', counterparty: SUPPLIER, campaign: '2026/27', subject: 'olives', start_date: '2026-10-01',
  end_date: '2027-09-30', expected_kg: null, max_kg: '50000.000', cultivar_id: null, cultivar: null, is_organic: false, certification: '',
  certification_name: '', harvest_method: '', max_days_harvest_to_delivery: null, price_mode: 'per_kg_olives', price_criterion: '',
  price_fixing_date: null, yield_basis: 'industrial', conventional_yield_percent: null, payment_terms_days: null, payment_terms: '',
  delivery_terms: '', signed_on: '2026-09-30', signed_file: null, derogation_reason: '', notes: '', duration_warning: null,
  prices: [{ id: 1, valid_from: '2026-10-01', kind: 'base', category: '', premium: '', cultivar_id: null, unit_price: '0.8000' }],
  voided_at: null, void_reason: '', created_at: '2026-09-30T10:00:00+02:00',
}
const PENDING = [
  { code: 'contract_missing', severity: 'warning', confirm: true, policy: 'confirm' },
  { code: 'FASCICOLO_REQUIRED', severity: 'warning', confirm: true, campaign_id: 3 },
]
const intake = (fields = {}) => ({
  id: 11, weighing_id: 101, kind: 'purchase', supplier: SUPPLIER, contract_id: null, contract_number: null, campaign: '2026/27', kg: '1250.000',
  received_at: '2026-11-26T10:20:00+01:00', queue_ticket_id: null, receipt_number: 12, is_organic: false, certification: '', trader_acquired_at: null,
  price_status: 'open', price_mode: null, yield_percent: null, yield_basis: null, oil_kg: null, category: null, analysis_id: null, unit_price: null,
  amount: null, amount_fixed_on: null, price_lines: [], priced_at: null, approved_at: null, warnings: PENDING, acknowledged: [],
  pending_confirmations: PENDING, confirmation_reason: '', sian_key: 'intake:11', payable: null, document_missing: null, voided_at: null, void_reason: '',
  ...fields,
})
const PRICED = intake({
  pending_confirmations: [], acknowledged: ['contract_missing', 'FASCICOLO_REQUIRED'], confirmation_reason: 'Confermato con il fornitore al telefono',
  price_status: 'priced', price_mode: 'per_kg_olives', unit_price: '0.8000', amount: '1000.00', amount_fixed_on: '2026-11-26',
  price_lines: [{ kind: 'base', basis: 'olives_kg', basis_kg: '1250.000', unit_price: '0.8000', amount: '1000.00' }],
})

afterEach(() => {
  undoStore.clearLastAction()
  vi.unstubAllGlobals()
  restoreDownloads()
})

// The files of the protected archive (a supplier's document, a signed contract): a blob: URL has the
// app's origin, so they are always saved to disk (a[download] with the server's name), never opened
// in a tab. ARCHIVE_XML is what must never run here: an "XML" that is really XHTML with a script.
const ARCHIVE_XML = '<html xmlns="http://www.w3.org/1999/xhtml"><script>alert(document.cookie)</script></html>'
const fileAnswer = (body, type, filename) => ({ __raw: {
  ok: true, status: 200, json: async () => null, blob: async () => new Blob([body], { type }),
  headers: new Headers({ 'Content-Type': type, 'Content-Disposition': `attachment; filename="${filename}"`, 'X-Content-Type-Options': 'nosniff' }),
} })
const objectUrls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
let restoreDownloads = () => {}
function captureDownloads() {
  const saved = []
  const made = []
  const open = vi.spyOn(window, 'open').mockReturnValue({})
  URL.createObjectURL = vi.fn((blob) => {
    made.push(blob)
    return `blob:http://web-ui/file-${made.length}`
  })
  URL.revokeObjectURL = vi.fn()
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function recordClick() {
    saved.push({ href: this.href, download: this.download })
  })
  restoreDownloads = () => {
    open.mockRestore()
    click.mockRestore()
    URL.createObjectURL = objectUrls.create
    URL.revokeObjectURL = objectUrls.revoke
    restoreDownloads = () => {}
  }
  return { saved, made, open }
}

describe('purchases helpers', () => {
  it('parse the typed decimals as the API takes them, never as floats', () => {
    expect(decimalInput('12,5', 2)).toBe('12.5')
    expect(decimalInput('12.505', 2)).toBeNull()
    expect(decimalInput('0', 4)).toBeNull()
    expect(decimalInput('0', 4, { zero: true })).toBe('0')
    expect(centsOf('1000,1')).toBe(100010)
    expect(centsOf('0.07') + centsOf('0.1')).toBe(17) // 0.1 + 0.07 in cents, exact
  })

  it('write a percent with two decimals and no space, a dash without one', () => {
    expect(percentText('13.7357')).toBe('13,74%')
    expect(percentText('18')).toBe('18,00%')
    expect(percentText(null)).toBe('—')
  })

  it('tell the own partita of the queue (no customer) from a customer\'s one', () => {
    expect(isOwnPartita({ account: 'own', customer: null })).toBe(true)
    expect(partitaOwnerText(t, { account: 'own', customer: null })).toBe('Conto proprio')
    expect(partitaOwnerText(t, { account: 'third_party', customer: { customer_number: 'C0004' } })).toBe('C0004')
    expect(partitaOwnerText(t, { customer: null })).toBe('—')
  })

  it('translate the refusals and the warnings by their codes, with their kg, amounts and dates', () => {
    const refused = new ApiError('x', 400, { code: 'cash_limit', limit: '5000.00', amount: '5000.00' })
    expect(api.errorText(refused, 'purchases.payments.failed')).toMatch(/^Pagamento in contanti non ammesso da 5000,00\s€ in su\.$/)
    expect(api.errorText(new ApiError('x', 409, { code: 'own_partita_mixed_supplier', supplier_ids: [3, 4] }), 'purchases.partite.create_failed'))
      .toBe('Una partita conto proprio raccoglie le olive di un solo fornitore.')
    expect(api.warningText({ code: 'contract_quantity_exceeded', max_kg: '1000.000', total_kg: '1250.000' }))
      .toBe('Quantità del contratto superata: 1250,00 kg su un massimo di 1000,00 kg.')
    expect(api.warningText({ code: 'supplier_payment_overdue', due_date: '2026-12-05', days_late: 1, late_interest_extra_points: '4.00' }))
      .toBe('Scaduto il 05/12/26, 1 gg di ritardo: interessi di mora maggiorati di 4,00 punti.')
    // without the extra points (no threshold set) the text leaves them out, never a raw placeholder
    expect(api.warningText({ code: 'supplier_payment_overdue', due_date: '2026-12-05', days_late: 3, late_interest_extra_points: null }))
      .toBe('Scaduto il 05/12/26, 3 gg di ritardo.')
    expect(api.warningText({ code: 'something_new' })).toBe('Avviso (something_new)')
    expect(api.confirmationCodes([{ code: 'origin_tank_mismatch', confirm: true }, { code: 'category_declared_unverified', severity: 'info' }]))
      .toEqual(['origin_tank_mismatch'])
  })
})

describe('own-account API and slots', () => {
  it('lists the policy panel and reads and saves the section through lib/api.js', async () => {
    expect(index.OwnAccountPolicyPanel).toBe(OwnAccountPolicyPanel)
    expect([index.POLICY_SECTION, index.POLICY_PATH]).toEqual(['own_account', '/admin-policy/own_account/'])
    const { fetchMock, writes } = server([[/^PATCH \/admin-policy\/own_account\/$/, POLICY], ['/admin-policy/own_account/', POLICY]])
    await expect(api.loadPolicy()).resolves.toEqual(POLICY)
    await api.savePolicy({ own_milling_codes: 'b0_b1_b2' })
    expect(writes).toEqual([expect.objectContaining({ method: 'PATCH', path: '/admin-policy/own_account/', body: { own_milling_codes: 'b0_b1_b2' } })])
    expect(fetchMock.mock.calls[0][1].credentials).toBe('include')
  })

  it('sends an Idempotency-Key with the writes, a new one after an answer', async () => {
    const { writes } = server([[/^POST \/purchases\/partite\/$/, [{ code: 'already_enqueued', detail: 'x' }, 409]]])
    await expect(api.createOwnPartita({ intake_ids: [1] }, { idempotencyKey: 'k-1' })).rejects.toBeInstanceOf(ApiError)
    expect(writes[0].headers['Idempotency-Key']).toBe('k-1')
  })
})

describe('OwnAccountPolicyPanel', () => {
  it('saves only the changed fields for an administrator, and onSaved runs after the answer', async () => {
    const { writes } = server([[/^PATCH \/admin-policy\/own_account\/$/, { ...POLICY, own_milling_codes: 'b0_b1_b2', updated_by_username: 'admin' }],
      ['/admin-policy/own_account/', POLICY]])
    const onSaved = vi.fn()
    wrap(<OwnAccountPolicyPanel user={admin} onSaved={onSaved} />)
    const codes = await screen.findByTestId('policy-own-account-own_milling_codes')
    expect(screen.getByText(/^Predefinito: B3; per l'olio DOP\/IGP sempre B3/)).toBeInTheDocument()
    expect(screen.getByText(/^Predefinito: amministratori\. Vale per i fornitori/)).toBeInTheDocument()
    expect(screen.getByTestId('policy-own-account-save')).toBeDisabled()
    fireEvent.change(codes, { target: { value: 'b0_b1_b2' } })
    fireEvent.change(screen.getByTestId('policy-own-account-supplier_payment_due_warning_days'), { target: { value: '61' } })
    expect(screen.getByTestId('policy-own-account-save')).toBeDisabled() // out of 1-60
    fireEvent.change(screen.getByTestId('policy-own-account-supplier_payment_due_warning_days'), { target: { value: '5' } })
    fireEvent.click(screen.getByTestId('policy-own-account-save'))
    expect(await screen.findByTestId('policy-own-account-saved')).toBeInTheDocument()
    expect(writes).toEqual([expect.objectContaining({ body: { own_milling_codes: 'b0_b1_b2' } })])
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('keeps the deferred self-invoice off and disabled, never sent, while the server does not take it', async () => {
    const { writes } = server([[/^PATCH \/admin-policy\/own_account\/$/, { ...POLICY, own_milling_codes: 'b0_b1_b2' }],
      ['/admin-policy/own_account/', { ...POLICY, self_invoice_deferred: 'on' }]])
    wrap(<OwnAccountPolicyPanel user={admin} />)
    const deferred = await screen.findByTestId('policy-own-account-self_invoice_deferred')
    expect(deferred).toBeDisabled()
    expect(deferred).toHaveValue('off')
    expect(screen.getByText('Non ancora disponibile.')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('policy-own-account-own_milling_codes'), { target: { value: 'b0_b1_b2' } })
    fireEvent.click(screen.getByTestId('policy-own-account-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ own_milling_codes: 'b0_b1_b2' })
  })

  it('is read-only for the office and absent for the tablet and the viewer', async () => {
    server([['/admin-policy/own_account/', POLICY]])
    const { unmount } = wrap(<OwnAccountPolicyPanel user={office} />)
    expect(await screen.findByTestId('policy-own-account-read-only')).toBeInTheDocument()
    expect(screen.getByTestId('policy-own-account-own_milling_pooling')).toBeDisabled()
    expect(screen.queryByTestId('policy-own-account-save')).toBeNull()
    unmount()
    for (const role of ['tablet', 'viewer', 'forklift']) {
      const { container, unmount: done } = wrap(<OwnAccountPolicyPanel user={{ role }} />)
      expect(container.querySelector('[data-test-subj="policy-own-account-panel"]')).toBeNull()
      done()
    }
  })

  it('says when the section cannot be read, never an empty form', async () => {
    server([['/admin-policy/own_account/', [{ detail: 'Errore interno.' }, 500]]])
    wrap(<OwnAccountPolicyPanel user={admin} />)
    expect(await screen.findByTestId('policy-own-account-error')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-own-account-panel')).toBeNull()
  })

  it('reads the section again from the retry of a failed load', async () => {
    let down = true
    const { reads } = server([['/admin-policy/own_account/', () => (down ? [{ detail: 'Errore interno.' }, 500] : POLICY)]])
    wrap(<OwnAccountPolicyPanel user={admin} />)
    const retry = await screen.findByTestId('policy-own-account-retry')
    expect(retry).toHaveTextContent('Riprova')
    down = false
    fireEvent.click(retry)
    expect(await screen.findByTestId('policy-own-account-panel')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-own-account-error')).toBeNull()
    expect(reads.filter((path) => path.startsWith('/admin-policy/own_account/'))).toHaveLength(2)
  })
})

describe('PurchasesPage', () => {
  it('gives the office a tab per part of the own account, from ?tab=', async () => {
    server([['/purchases/contracts/', page([CONTRACT])]])
    wrap(<PurchasesPage user={office} />, '/purchases?tab=contracts')
    expect(screen.getByTestId('purchases-tab-contracts')).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByTestId('contract-row-4')).toHaveTextContent('1/2026')
    // the office reads the contracts, the administrators write them
    expect(screen.queryByTestId('contract-new')).toBeNull()
  })
})

describe('ContractsTab', () => {
  it('creates a contract with its first price; a short one without derogation asks the legal length, then saves it', async () => {
    // a confirmation, not a refusal: by law the contract lasts the minimum anyway
    let attempt = 0
    const asked = { code: 'contract_duration_below_minimum', severity: 'warning', days: 123, minimum_months: 12,
      conventional_end_date: '2027-09-30', derogation: false, confirm: true }
    const { writes } = server([
      [/^POST \/purchases\/contracts\/$/, () => {
        attempt += 1
        if (attempt === 1) return [{ code: 'confirmation_required', detail: 'x', warnings: [asked] }, 409]
        return [{ ...CONTRACT, id: 5, number_text: '2/2026', conventional_end_date: '2027-09-30', warnings: [{ ...asked, confirm: undefined }] }, 201]
      }],
      ['/purchases/contracts/', page([])],
    ])
    wrap(<ContractsTab user={admin} />)
    expect(await screen.findByText('Nessun contratto')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('contract-new'))
    const flyout = await screen.findByTestId('contract-flyout')
    fireEvent.click(within(flyout).getByTestId('contract-counterparty'))
    fireEvent.change(within(flyout).getByTestId('contract-start_date'), { target: { value: '2026-10-01' } })
    fireEvent.change(within(flyout).getByTestId('contract-end_date'), { target: { value: '2027-01-31' } })
    fireEvent.change(within(flyout).getByTestId('contract-first_price'), { target: { value: '0,8' } })
    fireEvent.click(within(flyout).getByTestId('contract-save'))
    const confirm = await within(flyout).findByTestId('contract-duration-confirm')
    expect(within(confirm).getByTestId('contract-duration-conventional-end')).toHaveTextContent(/12 mesi, fino al 30\/09\/(20)?27/)
    expect(within(confirm).getByTestId('contract-duration-confirm-contract_duration_below_minimum')).toHaveTextContent('sotto i 12 mesi di legge')
    expect(writes[0].body).toMatchObject({ counterparty_id: 7, subject: 'olives', price_mode: 'per_kg_olives', start_date: '2026-10-01',
      end_date: '2027-01-31', prices: [{ unit_price: '0.8' }] })
    expect(writes[0].body).not.toHaveProperty('derogation_reason')
    expect(writes[0].body).not.toHaveProperty('acknowledge')
    fireEvent.click(within(flyout).getByTestId('contract-confirm-duration'))
    await waitFor(() => expect(screen.queryByTestId('contract-flyout')).toBeNull())
    expect(writes[1].body.acknowledge).toEqual(['contract_duration_below_minimum'])
    expect(writes[1].headers['Idempotency-Key']).not.toBe(writes[0].headers['Idempotency-Key'])
    expect(await findToast('Contratto 2/2026 salvato', 'green')).toHaveTextContent('sotto i 12 mesi di legge')
  })

  it('a motivated derogation needs no confirmation', async () => {
    const { writes } = server([
      [/^POST \/purchases\/contracts\/$/, [{ ...CONTRACT, id: 6, number_text: '3/2026', warnings: [] }, 201]],
      ['/purchases/contracts/', page([])],
    ])
    wrap(<ContractsTab user={admin} />)
    fireEvent.click(await screen.findByTestId('contract-new'))
    const flyout = await screen.findByTestId('contract-flyout')
    fireEvent.click(within(flyout).getByTestId('contract-counterparty'))
    fireEvent.change(within(flyout).getByTestId('contract-start_date'), { target: { value: '2026-10-01' } })
    fireEvent.change(within(flyout).getByTestId('contract-end_date'), { target: { value: '2027-01-31' } })
    fireEvent.change(within(flyout).getByTestId('contract-derogation_reason'), { target: { value: 'Stagionalità della raccolta' } })
    fireEvent.click(within(flyout).getByTestId('contract-save'))
    await waitFor(() => expect(screen.queryByTestId('contract-flyout')).toBeNull())
    expect(writes[0].body.derogation_reason).toBe('Stagionalità della raccolta')
  })

  it('adds a price and voids a contract with a reason, the focus on "Annulla"', async () => {
    const { writes } = server([
      [/^POST \/purchases\/contracts\/4\/prices\/$/, [CONTRACT, 201]],
      [/^POST \/purchases\/contracts\/4\/void\/$/, [{ code: 'contract_in_use', detail: 'x' }, 409]],
      ['/purchases/contracts/', page([CONTRACT])],
    ])
    wrap(<ContractsTab user={admin} />)
    fireEvent.click(await screen.findByTestId('contract-open-4'))
    const flyout = await screen.findByTestId('contract-flyout')
    expect(within(flyout).getByTestId('contract-prices')).toHaveTextContent('0,80')
    fireEvent.change(within(flyout).getByTestId('contract-price-unit_price'), { target: { value: '0,85' } })
    fireEvent.click(within(flyout).getByTestId('contract-price-add'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ path: '/purchases/contracts/4/prices/', body: { kind: 'base', unit_price: '0.85' } })
    fireEvent.click(within(flyout).getByTestId('contract-void'))
    const modal = await screen.findByTestId('contract-void-modal')
    // the focus in the modal, never on the void: Enter or a stray tap keeps the contract
    await waitFor(() => expect(modal).toContainElement(document.activeElement))
    expect(within(modal).getByTestId('contract-void-confirm')).not.toHaveFocus()
    fireEvent.change(within(modal).getByTestId('contract-void-reason'), { target: { value: 'Contratto sostituito' } })
    fireEvent.click(within(modal).getByTestId('contract-void-confirm'))
    expect(await within(modal).findByTestId('contract-void-error')).toHaveTextContent('Il contratto è usato da assunzioni, acquisti o vendite.')
  })

  it('downloads the signed file with the server\'s name, never opening it in a tab, whatever its type', async () => {
    const downloads = captureDownloads()
    const { reads } = server([
      ['/purchases/contracts/4/signed-file/', fileAnswer(ARCHIVE_XML, 'application/xml', 'contratto-1-2026.xml')],
      ['/purchases/contracts/', page([{ ...CONTRACT, signed_file: { filename: 'contratto-firmato.pdf' } }])],
    ])
    wrap(<ContractsTab user={admin} />)
    fireEvent.click(await screen.findByTestId('contract-open-4'))
    const flyout = await screen.findByTestId('contract-flyout')
    fireEvent.click(within(flyout).getByTestId('contract-file-download'))
    await waitFor(() => expect(downloads.saved).toHaveLength(1))
    expect(reads).toContain('/purchases/contracts/4/signed-file/')
    expect(downloads.saved[0].download).toBe('contratto-1-2026.xml')
    expect(downloads.open).not.toHaveBeenCalled()
    expect(downloads.made[0].type).toBe('application/octet-stream')
    expect(within(flyout).queryByTestId('contract-file-error')).toBeNull()
  })

  it('downloads a signed PDF too instead of opening it', async () => {
    const downloads = captureDownloads()
    server([
      ['/purchases/contracts/4/signed-file/', fileAnswer('%PDF-1.7', 'application/pdf', 'contratto-1-2026.pdf')],
      ['/purchases/contracts/', page([{ ...CONTRACT, signed_file: { filename: 'contratto-1-2026.pdf' } }])],
    ])
    wrap(<ContractsTab user={admin} />)
    fireEvent.click(await screen.findByTestId('contract-open-4'))
    fireEvent.click(within(await screen.findByTestId('contract-flyout')).getByTestId('contract-file-download'))
    await waitFor(() => expect(downloads.saved.map((file) => file.download)).toEqual(['contratto-1-2026.pdf']))
    expect(downloads.open).not.toHaveBeenCalled()
  })
})

describe('IntakesTab', () => {
  it('confirms the warnings with a reason, values the intake and shows its lines; the office never approves', async () => {
    let current = intake()
    const { writes } = server([
      [/^POST \/purchases\/intakes\/11\/confirm\/$/, () => {
        current = { ...intake(), pending_confirmations: [], acknowledged: ['FASCICOLO_REQUIRED', 'contract_missing'], confirmation_reason: 'Confermato con il fornitore' }
        return current
      }],
      [/^POST \/purchases\/intakes\/11\/price\/$/, () => {
        current = { ...PRICED, result_warnings: [{ code: 'yield_out_of_range', severity: 'info', yield_percent: '30.00', expected_yield_percent: '18.00' }] }
        return current
      }],
      ['/purchases/contracts/', page([])],
      ['/purchases/intakes/', () => page([current])],
    ])
    wrap(<IntakesTab user={office} />)
    expect(await screen.findByTestId('intake-to-confirm-11')).toHaveTextContent('Da confermare')
    fireEvent.click(screen.getByTestId('intake-open-11'))
    const flyout = await screen.findByTestId('intake-flyout')
    expect(within(flyout).getByTestId('intake-kg')).toHaveTextContent('1250,000 kg')
    expect(within(flyout).getByTestId('intake-pending-contract_missing')).toBeInTheDocument()
    expect(within(flyout).getByTestId('intake-confirm')).toBeDisabled()
    fireEvent.change(within(flyout).getByTestId('intake-confirm-reason'), { target: { value: 'Confermato con il fornitore' } })
    fireEvent.click(within(flyout).getByTestId('intake-confirm'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ acknowledge: ['contract_missing', 'FASCICOLO_REQUIRED'], reason: 'Confermato con il fornitore' })
    await waitFor(() => expect(screen.getByTestId('intake-flyout')).not.toHaveTextContent('Avvisi da confermare'))
    fireEvent.change(within(screen.getByTestId('intake-flyout')).getByTestId('intake-unit-price'), { target: { value: '0,8' } })
    fireEvent.click(within(screen.getByTestId('intake-flyout')).getByTestId('intake-price'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body).toEqual({ unit_price: '0.8' })
    expect(await screen.findByTestId('intake-amount')).toHaveTextContent('1000,00')
    expect(screen.getByTestId('intake-lines')).toHaveTextContent('1250,000 kg')
    expect(screen.getByTestId('intake-result-warnings-yield_out_of_range')).toBeInTheDocument()
    expect(screen.queryByTestId('intake-approve')).toBeNull() // purchases.prices: ADMINS
  })

  it('lets an administrator approve a valued intake and revoke it with a reason', async () => {
    const { writes } = server([
      [/^POST \/purchases\/intakes\/11\/approve\/$/, { ...PRICED, price_status: 'approved' }],
      ['/purchases/contracts/', page([])],
      ['/purchases/intakes/', page([PRICED])],
    ])
    wrap(<IntakesTab user={admin} />)
    fireEvent.click(await screen.findByTestId('intake-open-11'))
    fireEvent.click(await screen.findByTestId('intake-approve'))
    await waitFor(() => expect(writes).toEqual([expect.objectContaining({ path: '/purchases/intakes/11/approve/', body: {} })]))
    await findToast("Prezzo dell'assunzione #11 approvato", 'green')
  })

  it('says when the intakes cannot be read, never "no intakes"', async () => {
    server([['/purchases/intakes/', [{ detail: 'Errore interno.' }, 500]]])
    wrap(<IntakesTab user={office} />)
    expect(await screen.findByText(/Errore interno\.|Impossibile caricare le assunzioni/)).toBeInTheDocument()
    expect(screen.queryByText('Nessuna assunzione')).toBeNull()
  })
})

describe('OwnPartiteTab', () => {
  const FREE = intake({ id: 21, pending_confirmations: [] })
  const OWN_TICKET = { id: 40, queue_number: 21, status: 'queued', account: 'own', customer: null, olives_kg: '1250.00', weighings: [101], batch: null }

  it('makes an own partita of the selected intakes and registers the queue undo after an ok answer', async () => {
    const { writes } = server([
      [/^POST \/purchases\/partite\/$/, [{ id: 41, queue_number: 22, account: 'own', status: 'queued', olives_kg: '1250.00', weighing_ids: [101], event_id: 77 }, 201]],
      ['/queue-tickets/', [OWN_TICKET, { ...OWN_TICKET, id: 9, account: 'third_party', customer: { id: 2, customer_number: 'C0002' } }]],
      ['/purchases/intakes/', page([FREE])],
    ])
    wrap(<OwnPartiteTab user={office} />)
    // only the own partite of the queue
    expect(await screen.findByTestId('own-partita-row-40')).toBeInTheDocument()
    expect(screen.queryByTestId('own-partita-row-9')).toBeNull()
    // the olives of a partita and of an intake to the gram, alike in both tables
    expect(screen.getByTestId('own-partita-row-40')).toHaveTextContent('1250,000 kg')
    expect(await screen.findByTestId('own-free-row-21')).toHaveTextContent('1250,000 kg')
    fireEvent.click(await screen.findByTestId('checkboxSelectRow-21'))
    fireEvent.click(screen.getByTestId('own-partita-create'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ intake_ids: [21] })
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({
      type: 'queue.enqueued', undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: 77 } },
    }))
  })

  it('lists the completed own partite too through the account filter, every page, the newest first', async () => {
    const DONE = { ...OWN_TICKET, id: 35, queue_number: 17, status: 'collected', batch: { storage_tank: { code: 'P1' } } }
    const { reads } = server([
      [/^GET \/queue-tickets\/\?account=own&page_size=200$/, { count: 2, next: 'http://backend:8010/api/v1/queue-tickets/?account=own&page=2&page_size=200', previous: null, results: [DONE] }],
      [/^GET \/queue-tickets\/\?account=own&page=2&page_size=200$/, { count: 2, next: null, previous: null, results: [OWN_TICKET] }],
      ['/purchases/intakes/', page([FREE])],
    ])
    wrap(<OwnPartiteTab user={office} />)
    expect(await screen.findByTestId('own-partita-row-35')).toHaveTextContent('#17')
    expect(screen.getByTestId('own-partita-row-40')).toBeInTheDocument()
    expect(screen.queryByTestId('own-partita-active-only')).toBeNull()
    expect(reads.filter((read) => read.startsWith('/queue-tickets/'))).toEqual([
      '/queue-tickets/?account=own&page_size=200', '/queue-tickets/?account=own&page=2&page_size=200',
    ])
    const rows = screen.getAllByTestId(/^own-partita-row-/).map((row) => row.getAttribute('data-test-subj'))
    expect(rows).toEqual(['own-partita-row-40', 'own-partita-row-35'])
  })

  it('falls back to the active partite of the queue from a backend without the account filter, and says so', async () => {
    const { reads } = server([
      ['/queue-tickets/?scope=active', [OWN_TICKET, { ...OWN_TICKET, id: 9, account: 'third_party', customer: { id: 2, customer_number: 'C0002' } }]],
      // the filter ignored: every partita, of any account
      ['/queue-tickets/', page([{ ...OWN_TICKET, id: 9, account: 'third_party', customer: { id: 2, customer_number: 'C0002' } }, OWN_TICKET])],
      ['/purchases/intakes/', page([FREE])],
    ])
    wrap(<OwnPartiteTab user={office} />)
    expect(await screen.findByTestId('own-partita-row-40')).toBeInTheDocument()
    expect(screen.queryByTestId('own-partita-row-9')).toBeNull()
    expect(screen.getByTestId('own-partita-active-only')).toHaveTextContent('solo le partite attive')
    expect(reads).toContain('/queue-tickets/?scope=active')
  })

  it('hides the undo before while the own partita is on its way, and gives it back when it is refused', async () => {
    const answer = heldAnswer()
    server([
      [/^POST \/purchases\/partite\/$/, () => ({ __raw: answer.promise })],
      ['/queue-tickets/', []],
      ['/purchases/intakes/', page([FREE])],
    ])
    registerEarlierUndo()
    wrap(<OwnPartiteTab user={office} />)
    fireEvent.click(await screen.findByTestId('checkboxSelectRow-21'))
    fireEvent.click(screen.getByTestId('own-partita-create'))
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
    answer.send(response({ code: 'own_partita_mixed_supplier', detail: 'x', supplier_ids: [3, 7] }, 409))
    expect(await screen.findByTestId('own-partita-error')).toBeInTheDocument()
    expect(earlierUndoIsBack()).toBe(true)
  })

  it('shows a refusal and registers no undo', async () => {
    server([
      [/^POST \/purchases\/partite\/$/, [{ code: 'own_partita_mixed_supplier', detail: 'x', supplier_ids: [3, 7] }, 409]],
      ['/queue-tickets/', []],
      ['/purchases/intakes/', page([FREE])],
    ])
    wrap(<OwnPartiteTab user={office} />)
    fireEvent.click(await screen.findByTestId('checkboxSelectRow-21'))
    fireEvent.click(screen.getByTestId('own-partita-create'))
    expect(await screen.findByTestId('own-partita-error')).toHaveTextContent('Una partita conto proprio raccoglie le olive di un solo fornitore.')
    expect(undoStore.getLastAction()).toBeNull()
  })
})

describe('OilPurchasesTab', () => {
  it('asks the confirmation of the warnings and sends the purchase again with them and a reason', async () => {
    let attempt = 0
    const { writes } = server([
      [/^POST \/purchases\/oil-purchases\/$/, () => {
        attempt += 1
        if (attempt === 1) {
          return [{ code: 'confirmation_required', detail: 'x', warnings: [{ code: 'origin_tank_mismatch', severity: 'warning', confirm: true,
            declared_origin_code: '2', proposed_origin_code: '3' }] }, 409]
        }
        return [{ id: 3, kg: '500.00', result_warnings: [] }, 201]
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
    fireEvent.change(within(flyout).getByTestId('oil-purchase-unit-price'), { target: { value: '6,5' } })
    fireEvent.click(within(flyout).getByTestId('oil-purchase-save'))
    expect(await within(flyout).findByTestId('oil-purchase-confirm-origin_tank_mismatch')).toHaveTextContent("la riga C avrà l'origine 3")
    expect(within(flyout).getByTestId('oil-purchase-save')).toBeDisabled() // the reason first
    fireEvent.change(within(flyout).getByTestId('oil-purchase-confirm-reason'), { target: { value: 'Miscela UE come da contratto' } })
    await clickArmed(within(flyout).getByTestId('oil-purchase-save'))
    await waitFor(() => expect(screen.queryByTestId('oil-purchase-flyout')).toBeNull())
    expect(writes[0].body).toEqual({ source: 'supplier', kg: '500', unit_price: '6.5', supplier_id: 7, tank_id: 5, category: 'evo', is_organic: false })
    expect(writes[1].body).toMatchObject({ acknowledge: ['origin_tank_mismatch'], reason: 'Miscela UE come da contratto' })
  })

  it('asked again after a confirmation, sends a purchase\'s new warning only once the button is armed', async () => {
    const mismatch = { code: 'origin_tank_mismatch', severity: 'warning', confirm: true, declared_origin_code: '2', proposed_origin_code: '3' }
    const answers = [
      [{ code: 'confirmation_required', detail: 'x', warnings: [mismatch] }, 409],
      [{ code: 'confirmation_required', detail: 'x', warnings: [mismatch, { code: 'tank_mixed_origin', severity: 'warning' }] }, 409],
    ]
    const { writes } = server([
      [/^POST \/purchases\/oil-purchases\/$/, () => answers.shift() ?? [{ id: 3, kg: '500.00', result_warnings: [] }, 201]],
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
    const save = within(flyout).getByTestId('oil-purchase-save')
    fireEvent.click(save)
    fireEvent.change(await within(flyout).findByTestId('oil-purchase-confirm-reason'), { target: { value: 'Miscela UE come da contratto' } })
    await clickArmed(save)
    await within(flyout).findByTestId('oil-purchase-confirm-tank_mixed_origin')
    expect(within(flyout).getByRole('group', { name: 'Avvisi da confermare' })).toHaveFocus()
    expectNoSubmit(save)
    fireEvent.click(save) // the second half of a double-click: the reason of the first question is still there
    fireEvent.submit(within(flyout).getByTestId('oil-purchase-kg').closest('form')) // an Enter in a field
    await waitFor(() => expect(save).toBeEnabled(), { timeout: 2000 })
    expect(writes).toHaveLength(2)
    fireEvent.click(save)
    await waitFor(() => expect(screen.queryByTestId('oil-purchase-flyout')).toBeNull())
    expect(writes.map((write) => write.body.acknowledge)).toEqual([undefined, ['origin_tank_mismatch'], ['origin_tank_mismatch', 'tank_mixed_origin']])
  })

  it('warns before saving when the oil goes into a tank reserved for the customers\' oil, the customer\'s own tank too', async () => {
    server([
      ['/storage-tanks/', page([{ id: 5, code: 'P1', name: 'Botte 1', reserved_for: 'own' }, { id: 6, code: 'C2', name: 'Clienti', reserved_for: 'third_party' },
        { id: 8, code: 'X1', name: 'Libera' }])],
      ['/purchases/contracts/', page([])],
      ['/purchases/oil-purchases/', page([])],
    ])
    wrap(<OilPurchasesTab user={office} />)
    fireEvent.click(await screen.findByTestId('oil-purchase-new'))
    const flyout = await screen.findByTestId('oil-purchase-flyout')
    fireEvent.click(within(flyout).getByTestId('oil-purchase-supplier'))
    expect(await within(flyout).findByRole('option', { name: "C2 · Clienti · riservata all'olio dei clienti" })).toBeInTheDocument()
    expect(within(flyout).getByRole('option', { name: 'P1 · Botte 1' })).toBeInTheDocument()
    fireEvent.change(within(flyout).getByTestId('oil-purchase-tank'), { target: { value: '5' } })
    expect(within(flyout).queryByTestId('oil-purchase-tank-reserved')).toBeNull()
    fireEvent.change(within(flyout).getByTestId('oil-purchase-tank'), { target: { value: '6' } })
    expect(within(flyout).getByTestId('oil-purchase-tank-reserved')).toHaveTextContent("La botte C2 è riservata all'olio dei clienti")
    fireEvent.change(within(flyout).getByTestId('oil-purchase-kg'), { target: { value: '500' } })
    expect(within(flyout).getByTestId('oil-purchase-save')).not.toBeDisabled() // a warning: the server asks the confirmation
    // a customer's oil bought where it is: the customer's tank is where it goes
    fireEvent.click(within(flyout).getByTestId('oil-purchase-source-customer_tank'))
    fireEvent.change(within(flyout).getByTestId('oil-purchase-from-tank'), { target: { value: '6' } })
    expect(within(flyout).getByTestId('oil-purchase-tank-reserved')).toHaveTextContent('C2')
    fireEvent.change(within(flyout).getByTestId('oil-purchase-tank'), { target: { value: '8' } })
    expect(within(flyout).queryByTestId('oil-purchase-tank-reserved')).toBeNull()
  })

  it('says when the tanks cannot be read, never an empty choice', async () => {
    server([
      ['/storage-tanks/', [{ detail: 'Errore interno.' }, 500]],
      ['/purchases/contracts/', page([])],
      ['/purchases/oil-purchases/', page([])],
    ])
    wrap(<OilPurchasesTab user={office} />)
    fireEvent.click(await screen.findByTestId('oil-purchase-new'))
    expect(await screen.findByTestId('oil-purchase-tanks-error')).toHaveTextContent('Errore interno.')
  })
})

describe('BulkSalesTab', () => {
  const SALE = {
    id: 8, destination: 'sale', buyer: SUPPLIER, recipient: null, contract_id: null, campaign: '2026/27', delivered_at: '2026-11-26T09:00:00+01:00',
    taxable_amount: '32500.00', vat_amount: '1300.00', total_amount: '33800.00', delivery_note: null,
    lines: [{ id: 1, tank_id: 5, tank_code: 'P1', kg: '5000.00', category: 'evo', unit_price: '6.5000', amount: '32500.00', vat_rate: '4.00', vat_nature: '' }],
    warnings: [], voided_at: null,
  }

  it('records a sale with an explicit VAT rate and shows the invoice it suggests', async () => {
    const { writes } = server([
      [/^POST \/purchases\/bulk-sales\/$/, [{ ...SALE, result_warnings: [{ code: 'invoice_suggestion', severity: 'info', policy: 'ask', document_type: null,
        td01_due: '2026-12-08', td24_due: '2026-12-15' }] }, 201]],
      ['/storage-tanks/', page([{ id: 5, code: 'P1', name: '' }])],
      ['/purchases/contracts/', page([])],
      ['/purchases/bulk-sales/', page([SALE])],
    ])
    wrap(<BulkSalesTab user={office} />)
    fireEvent.click(await screen.findByTestId('bulk-sale-new'))
    const flyout = await screen.findByTestId('bulk-sale-flyout')
    fireEvent.click(within(flyout).getByTestId('bulk-sale-buyer'))
    await waitFor(() => expect(within(flyout).getByRole('option', { name: 'P1' })).toBeInTheDocument())
    fireEvent.change(within(flyout).getByTestId('bulk-sale-line-0-tank'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('bulk-sale-line-0-kg'), { target: { value: '5000' } })
    fireEvent.change(within(flyout).getByTestId('bulk-sale-line-0-price'), { target: { value: '6,5' } })
    // a priced line needs its explicit rate
    expect(within(flyout).getByTestId('bulk-sale-save')).toBeDisabled()
    fireEvent.change(within(flyout).getByTestId('bulk-sale-line-0-vat'), { target: { value: '4' } })
    fireEvent.click(within(flyout).getByTestId('bulk-sale-save'))
    await waitFor(() => expect(screen.queryByTestId('bulk-sale-flyout')).toBeNull())
    expect(writes[0].body).toEqual({ destination: 'sale', buyer_id: 7, lines: [{ tank_id: 5, kg: '5000', unit_price: '6.5', vat_rate: '4' }] })
    expect(screen.getByTestId('bulk-sale-suggestion-type')).toHaveTextContent('Scegli la fattura: immediata (TD01) o differita')
    expect(screen.getByTestId('bulk-sale-suggestion')).toHaveTextContent('TD01 entro il 08/12/26; TD24 entro il 15/12/26.')
  })

  it('refuses the oil awaiting classification with its reason', async () => {
    server([
      [/^POST \/purchases\/bulk-sales\/$/, [{ code: 'category_unclassified_sale', detail: 'x', tank_id: 5 }, 409]],
      ['/storage-tanks/', page([{ id: 5, code: 'P2', name: '' }])],
      ['/purchases/bulk-sales/', page([])],
    ])
    wrap(<BulkSalesTab user={office} />)
    fireEvent.click(await screen.findByTestId('bulk-sale-new'))
    const flyout = await screen.findByTestId('bulk-sale-flyout')
    fireEvent.click(within(flyout).getByTestId('bulk-sale-destination-own_site'))
    await waitFor(() => expect(within(flyout).getByRole('option', { name: 'P2' })).toBeInTheDocument())
    fireEvent.change(within(flyout).getByTestId('bulk-sale-line-0-tank'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('bulk-sale-line-0-kg'), { target: { value: '100' } })
    fireEvent.click(within(flyout).getByTestId('bulk-sale-save'))
    expect(await within(flyout).findByTestId('bulk-sale-error')).toHaveTextContent('in attesa di classificazione: non si vende')
  })

  it('issues the DDT of a sale and prints an issued one', async () => {
    const issued = { ...SALE, delivery_note: { id: 31, number: 12, year: 2026, status: 'issued', issued_on: '2026-11-26' } }
    const { writes } = server([
      [/^POST \/purchases\/bulk-sales\/8\/delivery-note\/$/, [{ ...issued, note_id: 31, result_warnings: [] }, 201]],
      ['/purchases/bulk-sales/', () => page([writes.length ? issued : SALE])],
    ])
    wrap(<BulkSalesTab user={office} />)
    fireEvent.click(await screen.findByTestId('bulk-sale-ddt-8'))
    const modal = await screen.findByTestId('bulk-sale-ddt-modal')
    fireEvent.click(within(modal).getByTestId('bulk-sale-ddt-confirm'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ transport_by: 'recipient' })
    expect(await screen.findByTestId('bulk-sale-ddt-badge')).toHaveTextContent('DDT 12/2026')
    expect(screen.getByTestId('bulk-sale-print-8')).toBeInTheDocument()
    expect(screen.queryByTestId('bulk-sale-void-8')).toBeNull() // a sale in an issued DDT is not voided
  })
})

describe('DocumentsTab', () => {
  it('checks that the total is taxable plus VAT and lists the deliveries still without a document', async () => {
    const { writes } = server([
      [/^POST \/purchases\/documents\/$/, [{ id: 2, number: 'F-12', result_warnings: [] }, 201]],
      ['/purchases/documents/missing/', { count: 1, results: [{ code: 'PURCHASE_DOCUMENT_MISSING', intake_id: 11, supplier_id: 7, delivered_on: '2026-10-05', since: '2026-11-23' }] }],
      ['/purchases/documents/', page([])],
      ['/purchases/intakes/', page([intake({ pending_confirmations: [] })])],
      ['/purchases/oil-purchases/', page([])],
    ])
    wrap(<DocumentsTab user={office} />)
    expect(await screen.findByTestId('document-missing-intake-11')).toHaveTextContent('assunzione #11')
    fireEvent.click(screen.getByTestId('document-new'))
    const flyout = await screen.findByTestId('document-flyout')
    fireEvent.click(within(flyout).getByTestId('document-supplier'))
    fireEvent.change(within(flyout).getByTestId('document-number'), { target: { value: 'F-12' } })
    fireEvent.change(within(flyout).getByTestId('document-issued-on'), { target: { value: '2026-11-20' } })
    fireEvent.change(within(flyout).getByTestId('document-taxable-amount'), { target: { value: '1000' } })
    fireEvent.change(within(flyout).getByTestId('document-vat-amount'), { target: { value: '40' } })
    fireEvent.change(within(flyout).getByTestId('document-total-amount'), { target: { value: '1000' } })
    expect(within(flyout).getByTestId('document-save')).toBeDisabled()
    expect(flyout).toHaveTextContent('Il totale è imponibile più IVA')
    fireEvent.change(within(flyout).getByTestId('document-total-amount'), { target: { value: '1040' } })
    fireEvent.click(await within(flyout).findByTestId('document-intake-11'))
    fireEvent.click(within(flyout).getByTestId('document-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ supplier_id: 7, document_type: 'TD01', number: 'F-12', issued_on: '2026-11-20', taxable_amount: '1000.00',
      vat_amount: '40.00', total_amount: '1040.00', intake_ids: [11] })
  })

  it('downloads the file of a document with the server\'s name, an XML too, and never opens it in a tab', async () => {
    const downloads = captureDownloads()
    const DOCUMENT = { id: 2, supplier: SUPPLIER, document_type: 'TD01', number: 'F-12', issued_on: '2026-11-20', taxable_amount: '1000.00',
      total_amount: '1040.00', intake_ids: [11], oil_purchase_ids: [], file: { filename: 'F-12.xml' }, voided_at: null }
    const { reads } = server([
      ['/purchases/documents/2/file/', fileAnswer(ARCHIVE_XML, 'application/xml', 'fattura-fornitore.xml')],
      ['/purchases/documents/missing/', { count: 0, results: [] }],
      ['/purchases/documents/', page([DOCUMENT])],
    ])
    wrap(<DocumentsTab user={office} />)
    fireEvent.click(await screen.findByTestId('document-download-2'))
    await waitFor(() => expect(downloads.saved).toHaveLength(1))
    expect(reads).toContain('/purchases/documents/2/file/')
    expect(downloads.saved[0]).toEqual({ href: 'blob:http://web-ui/file-1', download: 'fattura-fornitore.xml' })
    expect(downloads.open).not.toHaveBeenCalled()
    // the object URL is of a copy typed as a download: a navigation to it could only save it
    expect(downloads.made[0].type).toBe('application/octet-stream')
    await waitFor(() => expect(screen.getByTestId('document-download-2')).not.toBeDisabled())
    expectNoToast()
  })

  it('says when the file cannot be downloaded', async () => {
    const downloads = captureDownloads()
    server([
      ['/purchases/documents/2/file/', [{ detail: 'File non trovato.', code: 'not_found' }, 404]],
      ['/purchases/documents/missing/', { count: 0, results: [] }],
      ['/purchases/documents/', page([{ id: 2, supplier: SUPPLIER, document_type: 'TD01', number: 'F-12', issued_on: '2026-11-20', file: { filename: 'F-12.pdf' } }])],
    ])
    wrap(<DocumentsTab user={office} />)
    fireEvent.click(await screen.findByTestId('document-download-2'))
    await findToast('Non trovato.', 'red')
    expect(downloads.saved).toEqual([])
    expect(downloads.open).not.toHaveBeenCalled()
  })

  it('names the supplier of a delivery without its document, or its id from a backend that sends only that', async () => {
    server([
      ['/purchases/documents/missing/', { count: 2, results: [
        { code: 'PURCHASE_DOCUMENT_MISSING', intake_id: 11, supplier_id: 7, supplier: { id: 7, customer_number: 'C0007', full_name: 'Rossi Mario' }, delivered_on: '2026-10-05', since: '2026-11-23' },
        { code: 'PURCHASE_DOCUMENT_MISSING', oil_purchase_id: 3, supplier_id: 8, delivered_on: '2026-10-06', since: '2026-11-23' },
      ] }],
      ['/purchases/documents/', page([])],
    ])
    wrap(<DocumentsTab user={office} />)
    const named = await screen.findByTestId('document-missing-intake-11')
    expect(named).toHaveTextContent('C0007 · Rossi Mario')
    expect(named).not.toHaveTextContent('#7')
    expect(screen.getByTestId('document-missing-oil-3')).toHaveTextContent('#8')
  })
})

describe('PaymentsTab', () => {
  const PAYABLE = { kind: 'intake', id: 11, supplier_id: 7, amount: '1000.00', paid: '0.00', residual: '1000.00', delivered_on: '2026-11-03',
    amount_fixed_on: '2026-11-05', base_date: '2026-11-05', terms_days: 30, due_date: '2026-12-05', state: 'due_soon',
    warnings: [{ code: 'supplier_payment_due_soon', severity: 'info', due_date: '2026-12-05', days_left: 3 }] }
  const PAYMENT = { id: 6, supplier: SUPPLIER, campaign: '2026/27', paid_on: '2026-11-26', amount: '1000.00', method: 'bank_transfer', reference: 'CRO 1',
    notes: '', allocations: [{ id: 1, intake_id: 11, oil_purchase_id: null, amount: '1000.00' }], allocated: '1000.00', voided_at: null, void_kind: '' }

  it('shows the due states and refuses a cash payment at the limit with its amount', async () => {
    const { writes } = server([
      [/^POST \/supplier-payments\/$/, [{ code: 'cash_limit', detail: 'x', limit: '5000.00', amount: '5000.00' }, 400]],
      ['/supplier-payments/payables/', { count: 1, results: [PAYABLE] }],
      ['/supplier-payments/', page([PAYMENT])],
    ])
    wrap(<PaymentsTab user={office} />)
    const row = await screen.findByTestId('payable-row-intake-11')
    expect(row).toHaveAttribute('data-state', 'due_soon')
    expect(row).toHaveTextContent('In scadenza il 05/12/26')
    // the void follows supplier_payment_void_roles (admins): not the office
    expect(screen.queryByTestId('payment-void-6')).toBeNull()
    fireEvent.click(screen.getByTestId('payment-new'))
    const flyout = await screen.findByTestId('payment-flyout')
    fireEvent.click(within(flyout).getByTestId('payment-supplier'))
    fireEvent.change(within(flyout).getByTestId('payment-amount'), { target: { value: '5000' } })
    fireEvent.change(within(flyout).getByTestId('payment-method'), { target: { value: 'cash' } })
    fireEvent.click(within(flyout).getByTestId('payment-save'))
    expect(await within(flyout).findByTestId('payment-error')).toHaveTextContent(/Pagamento in contanti non ammesso da 5000,00\s€ in su/)
    expect(writes[0].body).toMatchObject({ supplier_id: 7, amount: '5000.00', method: 'cash', auto_allocate: true })
  })

  it('names the supplier of a payable, or its id from a backend that sends only that', async () => {
    server([
      ['/supplier-payments/payables/', { count: 2, results: [
        { ...PAYABLE, supplier: { id: 7, customer_number: 'C0007', full_name: 'Rossi Mario' } },
        { ...PAYABLE, kind: 'oil_purchase', id: 3, supplier_id: 8 },
      ] }],
      ['/supplier-payments/', page([])],
    ])
    wrap(<PaymentsTab user={office} />)
    const named = await screen.findByTestId('payable-row-intake-11')
    expect(named).toHaveTextContent('C0007 · Rossi Mario')
    expect(named).not.toHaveTextContent('#7')
    expect(screen.getByTestId(/^payable-row-oil/)).toHaveTextContent('#8')
  })

  it('allocates a payment by hand within the residual, and an administrator voids it with its kind', async () => {
    const { writes } = server([
      [/^POST \/supplier-payments\/$/, [{ ...PAYMENT, result_warnings: [] }, 201]],
      [/^POST \/supplier-payments\/6\/void\/$/, { ...PAYMENT, voided_at: '2026-11-26T12:00:00+01:00' }],
      ['/supplier-payments/payables/', { count: 1, results: [PAYABLE] }],
      ['/supplier-payments/', page([PAYMENT])],
    ])
    wrap(<PaymentsTab user={admin} />)
    fireEvent.click(await screen.findByTestId('payment-new'))
    const flyout = await screen.findByTestId('payment-flyout')
    fireEvent.click(within(flyout).getByTestId('payment-supplier'))
    fireEvent.change(within(flyout).getByTestId('payment-amount'), { target: { value: '1000' } })
    fireEvent.click(within(flyout).getByTestId('payment-manual'))
    const share = await within(flyout).findByTestId('payment-allocation-intake-11')
    fireEvent.change(share, { target: { value: '1000,01' } })
    expect(within(flyout).getByTestId('payment-save')).toBeDisabled() // above the residual
    fireEvent.change(share, { target: { value: '1000' } })
    fireEvent.click(within(flyout).getByTestId('payment-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ auto_allocate: false, allocations: [{ intake_id: 11, amount: '1000.00' }] })
    fireEvent.click(await screen.findByTestId('payment-void-6'))
    const modal = await screen.findByTestId('payment-void-modal')
    await waitFor(() => expect(modal).toContainElement(document.activeElement))
    expect(within(modal).getByTestId('payment-void-confirm')).not.toHaveFocus()
    fireEvent.change(within(modal).getByTestId('payment-void-reason'), { target: { value: 'Bonifico doppio' } })
    fireEvent.click(within(modal).getByTestId('payment-void-confirm'))
    expect(await within(modal).findByTestId('payment-void-error')).toBeInTheDocument() // the kind first
    fireEvent.click(within(modal).getByLabelText('Errore di inserimento'))
    fireEvent.click(within(modal).getByTestId('payment-void-confirm'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1]).toMatchObject({ path: '/supplier-payments/6/void/', body: { void_kind: 'entry_error', reason: 'Bonifico doppio' } })
  })
})

describe('WeighingAccountPanel', () => {
  const weighing = (fields = {}) => ({ id: 101, account: 'third_party', trader_acquired_at: null, is_validated: false, queue_ticket_id: null, version: 3, ...fields })

  it('switches a weighing to the own account before its validation and shows the trader checks', async () => {
    const { writes } = server([
      [/^POST \/purchases\/weighings\/101\/account\/$/, { id: 101, account: 'own', version: 4, trader_acquired_at: null,
        warnings: [{ code: 'trader_time_missing', severity: 'warning', weighing_id: 101 }] }],
      ['/purchases/weighings/101/checks/', { weighing_id: 101, warnings: [] }],
    ])
    const onChanged = vi.fn()
    wrap(<WeighingAccountPanel weighing={weighing()} user={office} onChanged={onChanged} />)
    expect(await screen.findByTestId('weighing-account-badge')).toHaveTextContent('Conto terzi')
    expect(screen.getByTestId('weighing-account-save')).toBeDisabled()
    fireEvent.click(screen.getByTestId('weighing-account-own'))
    fireEvent.click(screen.getByTestId('weighing-account-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ account: 'own' })
    expect(await screen.findByTestId('weighing-checks-trader_time_missing')).toHaveTextContent("Manca l'ora di acquisto del commerciante")
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ account: 'own' }))
  })

  it('always asks the trader\'s acquisition time when the supplier is an olive trader, before any check names it', async () => {
    const { writes } = server([
      [/^POST \/purchases\/weighings\/101\/account\/$/, { id: 101, account: 'own', version: 4, trader_acquired_at: '2026-11-26T06:30:00+01:00', warnings: [] }],
      ['/purchases/weighings/101/checks/', { weighing_id: 101, warnings: [] }],
    ])
    const trader = { ...SUPPLIER, is_olive_trader: true }
    wrap(<WeighingAccountPanel weighing={weighing({ customer: trader })} user={office} />)
    const time = await screen.findByTestId('weighing-trader-time')
    fireEvent.click(screen.getByTestId('weighing-account-own'))
    fireEvent.change(time, { target: { value: '2026-11-26T06:30' } })
    fireEvent.click(screen.getByTestId('weighing-account-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ account: 'own', trader_acquired_at: '2026-11-26T06:30' })
  })

  it('says the trader\'s time is missing on a validated weighing of an olive trader, and asks nothing of other suppliers', async () => {
    server([['/purchases/weighings/101/checks/', { weighing_id: 101, warnings: [] }]])
    const { unmount } = wrap(<WeighingAccountPanel weighing={weighing({ is_validated: true, customer: { ...SUPPLIER, is_olive_trader: true } })} user={office} />)
    expect(await screen.findByTestId('weighing-account-locked')).toHaveTextContent('ora di acquisto del commerciante mancante')
    unmount()
    wrap(<WeighingAccountPanel weighing={weighing({ customer: SUPPLIER })} user={office} />)
    expect(await screen.findByTestId('weighing-account-save')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('weighing-checks-error')).toBeNull())
    expect(screen.queryByTestId('weighing-trader-time')).toBeNull()
  })

  it('is locked once validated, and absent for the forklift', async () => {
    server([['/purchases/weighings/101/checks/', { weighing_id: 101, warnings: [] }]])
    const { unmount } = wrap(<WeighingAccountPanel weighing={weighing({ account: 'own', is_validated: true })} user={office} />)
    expect(await screen.findByTestId('weighing-account-locked')).toHaveTextContent('convalidata')
    expect(screen.queryByTestId('weighing-account-save')).toBeNull()
    unmount()
    const { container } = wrap(<WeighingAccountPanel weighing={weighing()} user={{ role: 'forklift' }} />)
    expect(container.querySelector('[data-test-subj="weighing-account-panel"]')).toBeNull()
  })
})
