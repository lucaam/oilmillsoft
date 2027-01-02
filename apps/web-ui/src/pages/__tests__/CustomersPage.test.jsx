import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderUi } from '../../test/renderUi'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import undoStore from '../../lib/undoStore'
import { earlierUndoIsBack, heldAnswer, registerEarlierUndo } from '../../test/undo'
import { ConnectivityProvider } from '../../offline/ConnectivityProvider'
import { objectStore } from '../../offline/db'
import { resetNetworkForTests } from '../../offline/network'
import { bindReadCacheUser, loadSnapshot } from '../../offline/readCache'
import { outboxEditorFor } from '../../offline/operations'
import { DATA_CHANGED_EVENT } from '../../lib/api'
import { typeInto } from '../../test/type'
import { TOUCH_MODE_STORAGE_KEY } from '../../hooks/useLayoutMode'

// The focus target of a notification, as the provider keeps it: set by a test, cleared by the page.
const { addToast, focus } = vi.hoisted(() => {
  const listeners = new Set()
  let target = null
  const set = (next) => {
    target = next
    listeners.forEach((listener) => listener())
  }
  return {
    addToast: vi.fn(),
    focus: {
      get: () => target,
      set,
      clear: () => set(null),
      reset: () => { target = null },
      subscribe: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
  }
})
vi.mock('../../notifications/NotificationProvider', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    useNotificationContext: () => ({
      addToast,
      focusTarget: useSyncExternalStore(focus.subscribe, focus.get),
      clearFocusTarget: focus.clear,
    }),
  }
})

// The "Contabilità" tab (fase-2-pagamenti-e-limiti.md §2.8): no tab today; here a feature
// that has one, to check how the flyout hosts it.
const { accountTab } = vi.hoisted(() => ({ accountTab: vi.fn() }))
vi.mock('../../features/credits/CustomerAccountPanel', () => ({
  customerAccountTab: accountTab,
  default: ({ customer }) => <p data-test-subj="account-panel">{`conto di ${customer.customer_number}`}</p>,
}))

// ... and the "Conformità" (ADM-1) and "Conto deposito" (ADM-2) tabs, in this order
// (amministrazione-sian-pacchetti.md §2 E0).
const { complianceTab, stockTab } = vi.hoisted(() => ({ complianceTab: vi.fn(), stockTab: vi.fn() }))
vi.mock('../../features/compliance/CustomerCompliancePanel', () => ({
  customerComplianceTab: complianceTab,
  default: () => <p data-test-subj="compliance-panel">conformità</p>,
}))
vi.mock('../../features/stock/CustomerStockPanel', () => ({
  customerStockTab: stockTab,
  default: ({ customer, user, onChanged }) => (
    <p data-test-subj="stock-panel" data-has-changed={String(typeof onChanged === 'function')}>{`deposito di ${customer.customer_number} per ${user.role}`}</p>
  ),
}))

// ... and the "Fattura elettronica" tab (WG-F), after them
const { einvoiceTab } = vi.hoisted(() => ({ einvoiceTab: vi.fn() }))
vi.mock('../../features/einvoicing/CustomerEInvoicePanel', () => ({
  customerEInvoiceTab: einvoiceTab,
  default: ({ customer }) => <p data-test-subj="einvoice-panel">{`fattura elettronica di ${customer.customer_number}`}</p>,
}))

import CustomersPage from '../CustomersPage'

const OFFICE = { id: 5, role: 'office', username: 'e2e.office' }
const CUSTOMER = {
  id: 7, version: 3, customer_number: 'C0007', first_name: 'Mario', middle_name: '', last_name: 'Rossi', full_name: 'Mario Rossi',
  street_type: 'Via', street_name: 'Roma', street_number: '1', street_snc: false, address: 'Via Roma 1', city: 'Bari', province: 'BA',
  postal_code: '70121', comune_code: '072006', country_code: 'IT', phone: '0801234567', mobile: '', email: '', birth_date: null,
  tax_code: 'RSSMRA80A01H501U', vat_number: '', is_member: true, conferitore: '', badge: '', residence: '',
  data_quality: { needs_correction: true, issues: ['missing_mobile', 'missing_email'] },
}
const COMPANY = {
  ...CUSTOMER, id: 8, version: 1, customer_number: 'C0008', first_name: '', last_name: 'Olivi Srl', full_name: 'Olivi Srl',
  tax_code: '', vat_number: '12345678903', mobile: '+393331112222', email: 'olivi@example.com', customer_type: 2,
  data_quality: { needs_correction: false, issues: [] },
}

const headers = (extra = {}) => new Headers({ 'Content-Type': 'application/json', ...extra })
const json = (data, status = 200, extra) => ({ ok: status < 400, status, headers: headers(extra), json: async () => data })

// The API of the test: every request is recorded; `routes` answers by "METHOD path".
let calls
let routes
function installApi(overrides = {}) {
  calls = []
  routes = {
    'GET /customers/': () => json({ results: [CUSTOMER, COMPANY], next: null }),
    'GET /customers/next-number/': () => json({ next_customer_number: 'C0009' }),
    ...overrides,
  }
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^\/api\/v1/, '').split('?')[0]
    const method = init.method || 'GET'
    const call = { method, path, headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : undefined }
    calls.push(call)
    const route = routes[`${method} ${path}`] || routes[`${method} *`]
    if (!route) return json({ detail: 'not found' }, 404)
    return route(call)
  }))
}
const writes = () => calls.filter((call) => call.method !== 'GET')

function renderPage(width = 1024, user = OFFICE) {
  window.innerWidth = width
  return renderUi(<CustomersPage user={user} />)
}

const flyout = () => document.querySelector('[data-test-subj="customer-form"]')

// role queries are slow on a page this size: test ids and selectors instead
async function openEdit(number = 'C0007') {
  const row = await screen.findByTestId(`customer-row-${number}`)
  fireEvent.click(within(row).getByTestId('customer-edit'))
  return waitFor(() => {
    expect(flyout()).not.toBeNull()
    return flyout()
  })
}

const field = (container, name) => container.querySelector(`[data-test-subj="customer-form-${name}"]`)
const type = typeInto
const saveButton = (container) => within(container).queryByText('Salva cliente')
// a click of a person: the focus moves to the button first
const clickSave = (container) => {
  const button = saveButton(container).closest('button')
  button.focus()
  fireEvent.click(button)
}

beforeEach(() => {
  accountTab.mockReset().mockReturnValue(null)
  complianceTab.mockReset().mockReturnValue(null)
  stockTab.mockReset().mockReturnValue(null)
  einvoiceTab.mockReset().mockReturnValue(null)
  addToast.mockReset()
  undoStore.setLastAction(null)
  installApi()
})

afterEach(() => {
  vi.clearAllMocks()
  undoStore.setLastAction(null)
  focus.reset()
})

describe('customer edit flyout and the Phase 2 tabs', () => {
  it('is the form alone while no feature has a tab', async () => {
    renderPage()
    const panel = await openEdit()
    expect(accountTab).toHaveBeenCalledWith(expect.objectContaining({ user: OFFICE, customer: expect.objectContaining({ id: 7 }) }))
    expect(panel.querySelector('[role="tablist"]')).toBeNull()
    expect(within(panel).getByRole('textbox', { name: /^Cognome \/ Ragione sociale/ })).toHaveValue('Rossi')
    expect(saveButton(panel)).toBeInTheDocument()
  })

  it("shows a feature's tab next to the form, and its panel instead of the form", async () => {
    accountTab.mockReturnValue({ id: 'account', labelKey: 'nav.credits', 'data-test-subj': 'credits-account-tab' })
    renderPage()
    const panel = await openEdit()

    fireEvent.click(within(panel).getByTestId('credits-account-tab'))
    expect(within(panel).getByTestId('account-panel')).toHaveTextContent('conto di C0007')
    expect(field(panel, 'last_name')).not.toBeVisible() // kept, with what was typed
    expect(saveButton(panel)).not.toBeInTheDocument()

    fireEvent.click(within(panel).getByTestId('customer-form-tab'))
    expect(within(panel).queryByTestId('account-panel')).not.toBeInTheDocument()
    expect(within(panel).getByRole('textbox', { name: /^Cognome \/ Ragione sociale/ })).toBeVisible()
    expect(saveButton(panel)).toBeInTheDocument()
  })

  it('puts the stock tab after the account and compliance ones, with the same panel contract', async () => {
    accountTab.mockReturnValue({ id: 'account', labelKey: 'nav.credits', 'data-test-subj': 'credits-account-tab' })
    complianceTab.mockReturnValue({ id: 'compliance', labelKey: 'admin_policies.tabs.compliance', 'data-test-subj': 'compliance-tab' })
    stockTab.mockReturnValue({ id: 'stock', labelKey: 'admin_policies.tabs.stock', 'data-test-subj': 'stock-tab' })
    renderPage()
    const panel = await openEdit()
    expect(stockTab).toHaveBeenCalledWith(expect.objectContaining({ user: OFFICE, customer: expect.objectContaining({ id: 7 }) }))
    const tabs = [...panel.querySelectorAll('[role="tab"]')].map((tab) => tab.getAttribute('data-test-subj'))
    expect(tabs).toEqual(['customer-form-tab', 'credits-account-tab', 'compliance-tab', 'stock-tab'])
    fireEvent.click(within(panel).getByTestId('stock-tab'))
    expect(within(panel).getByTestId('stock-panel')).toHaveTextContent('deposito di C0007 per office')
    expect(within(panel).getByTestId('stock-panel')).toHaveAttribute('data-has-changed', 'true')
    expect(saveButton(panel)).not.toBeInTheDocument()
  })

  it('puts the e-invoicing tab (WG-F) last, with the same panel contract', async () => {
    stockTab.mockReturnValue({ id: 'stock', labelKey: 'admin_policies.tabs.stock', 'data-test-subj': 'stock-tab' })
    einvoiceTab.mockReturnValue({ id: 'einvoice', labelKey: 'einvoicing.customer.tab', 'data-test-subj': 'einvoice-customer-tab' })
    renderPage()
    const panel = await openEdit()
    expect(einvoiceTab).toHaveBeenCalledWith(expect.objectContaining({ user: OFFICE, customer: expect.objectContaining({ id: 7 }) }))
    const tabs = [...panel.querySelectorAll('[role="tab"]')].map((tab) => tab.getAttribute('data-test-subj'))
    expect(tabs).toEqual(['customer-form-tab', 'stock-tab', 'einvoice-customer-tab'])
    expect(within(panel).getByTestId('einvoice-customer-tab')).toHaveTextContent('Fattura elettronica')
    fireEvent.click(within(panel).getByTestId('einvoice-customer-tab'))
    expect(within(panel).getByTestId('einvoice-panel')).toHaveTextContent('fattura elettronica di C0007')
    expect(saveButton(panel)).not.toBeInTheDocument()
  })
})

describe('the list', () => {
  it('filters with quality chips that count the customers, without the old button group', async () => {
    renderPage()
    await screen.findByTestId('customer-row-C0007')
    expect(document.querySelector('[data-test-subj^="customers-quality-"]')).toBeNull()
    // Rossi has a tax code but no mobile nor e-mail; the company has a VAT number, a mobile, an e-mail
    expect(screen.getByTestId('data-table-chip-all')).toHaveTextContent('2')
    expect(screen.getByTestId('data-table-chip-missing_mobile')).toHaveTextContent('1')
    expect(screen.getByTestId('data-table-chip-missing_email')).toHaveTextContent('1')
    expect(screen.getByTestId('data-table-chip-needs_correction')).toHaveTextContent('1')

    fireEvent.click(screen.getByTestId('data-table-chip-missing_mobile'))
    await waitFor(() => expect(screen.queryByTestId('customer-row-C0008')).toBeNull())
    expect(screen.getByTestId('customer-row-C0007')).toBeInTheDocument()
  })

  it('a load that fails is an error with "Riprova", never "no customers"', async () => {
    installApi({ 'GET /customers/': () => json({ detail: 'Errore del server' }, 500) })
    renderPage()
    expect(await screen.findByTestId('data-table-error')).toHaveTextContent('Errore del server')
    expect(screen.queryByTestId('data-table-empty')).toBeNull()
    routes['GET /customers/'] = () => json({ results: [CUSTOMER], next: null })
    fireEvent.click(screen.getByTestId('data-table-retry'))
    expect(await screen.findByTestId('customer-row-C0007')).toBeInTheDocument()
    expect(screen.queryByTestId('data-table-error')).toBeNull()
  })

  it('keeps the index of the customers on the device with ids and numbers only', async () => {
    bindReadCacheUser(OFFICE.id)
    renderPage()
    await screen.findByTestId('customer-row-C0007')
    await waitFor(async () => expect((await loadSnapshot('customer_index', { markStale: false }))?.data).toEqual([
      { id: 7, customer_number: 'C0007' },
      { id: 8, customer_number: 'C0008' },
    ]))
  })

  // a company as the server keeps it: the business name in full_name, no names of a person
  it('shows and sorts a company by its business name in «Cognome / Ragione sociale», edited in the form only', async () => {
    const company = { ...COMPANY, last_name: '', full_name: 'Agricola Olivi S.r.l.' }
    installApi({ 'GET /customers/': () => json({ results: [CUSTOMER, company], next: null }) })
    renderPage(1440)
    const rossi = await screen.findByTestId('customer-row-C0007')
    const headers = [...document.querySelectorAll('thead th')].map((cell) => cell.textContent)
    const column = headers.indexOf('Cognome / Ragione sociale')
    const cell = (number) => screen.getByTestId(`customer-row-${number}`).children[column]
    expect(cell('C0008')).toHaveTextContent(/^Agricola Olivi S\.r\.l\.$/)
    expect(within(cell('C0008')).queryByTestId('customer-inline-last_name')).toBeNull()
    expect(within(rossi.children[column]).getByTestId('customer-inline-last_name')).toHaveTextContent('Rossi')

    const order = () => [...document.querySelectorAll('[data-test-subj^="customer-row-"]')].map((row) => row.getAttribute('data-test-subj'))
    fireEvent.click(screen.getByTestId('data-table-sort-last_name'))
    await waitFor(() => expect(order()).toEqual(['customer-row-C0008', 'customer-row-C0007']))
    fireEvent.click(screen.getByTestId('data-table-sort-last_name'))
    await waitFor(() => expect(order()).toEqual(['customer-row-C0007', 'customer-row-C0008']))
  })

  it('edits in the cell only on a desktop with a mouse', async () => {
    renderPage(1024) // a tablet width
    const row = await screen.findByTestId('customer-row-C0007')
    expect(within(row).queryByTestId('customer-inline-mobile')).toBeNull()
  })
})

describe('saving', () => {
  it('an edit sends only the changed fields with If-Match and a key; the undo comes after the answer', async () => {
    let release
    routes['PATCH /customers/7/'] = () => new Promise((resolve) => { release = () => resolve(json({ ...CUSTOMER, mobile: '+393339990000', version: 4 }, 200, { ETag: '"4"' })) })
    renderPage()
    const panel = await openEdit()
    type(field(panel, 'mobile'), '+393339990000')
    fireEvent.click(saveButton(panel))

    await waitFor(() => expect(writes()).toHaveLength(1))
    const [patch] = writes()
    expect(patch).toMatchObject({ method: 'PATCH', path: '/customers/7/', body: { mobile: '+393339990000' } })
    expect(patch.headers['If-Match']).toBe('"3"')
    expect(patch.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(undoStore.getLastAction()).toBeNull() // not before the server said yes

    await act(async () => release())
    await waitFor(() => expect(flyout()).toBeNull())
    expect(undoStore.getLastAction()).toMatchObject({
      type: 'customer_edit',
      description: 'Ripristina il cliente C0007',
      // conditional on the version this save left: a later edit by someone else is never overwritten
      undo: { endpoint: '/customers/7/', method: 'PATCH', body: { mobile: '' }, ifMatch: 4 },
    })
  })

  // WH-P: the olive trader flag of CustomerSerializer (STAFF), sent as a changed field like any other
  it('switches a customer to olive trader and sends only that field', async () => {
    routes['GET /customers/'] = () => json({ results: [{ ...CUSTOMER, is_olive_trader: false, vat_regime: 'ordinary' }, COMPANY], next: null })
    routes['PATCH /customers/7/'] = () => json({ ...CUSTOMER, is_olive_trader: true, version: 4 }, 200, { ETag: '"4"' })
    renderPage()
    const panel = await openEdit()
    const trader = field(panel, 'is_olive_trader')
    expect(trader).not.toBeChecked()
    fireEvent.click(trader)
    expect(trader).toBeChecked()
    fireEvent.click(saveButton(panel))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toMatchObject({ method: 'PATCH', path: '/customers/7/', body: { is_olive_trader: true } })
    expect(Object.keys(writes()[0].body)).toEqual(['is_olive_trader'])
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ undo: { body: { is_olive_trader: false } } }))
  })

  // the oil operator flag of CustomerSerializer (STAFF), a box sent as a changed field
  it('marks a company as an oil operator with its box and sends only that field', async () => {
    routes['GET /customers/'] = () => json({ results: [{ ...CUSTOMER, is_oil_operator: false }, COMPANY], next: null })
    routes['PATCH /customers/7/'] = () => json({ ...CUSTOMER, is_oil_operator: true, version: 4 }, 200, { ETag: '"4"' })
    renderPage()
    const panel = await openEdit()
    const operator = within(panel).getByRole('checkbox', { name: "Operatore dell'olio" })
    expect(operator).toBe(field(panel, 'is_oil_operator'))
    expect(within(panel).getByText('Può comprare olio sfuso anche senza codice SIAN.')).toBeInTheDocument()
    expect(operator).not.toBeChecked()
    fireEvent.click(operator)
    fireEvent.click(saveButton(panel))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toMatchObject({ method: 'PATCH', path: '/customers/7/', body: { is_oil_operator: true } })
    expect(Object.keys(writes()[0].body)).toEqual(['is_oil_operator'])
  })

  it('says what the record misses, apart from what is wrong, and nothing for a complete one', async () => {
    renderPage()
    const panel = await openEdit()
    // codes only (today's backend): a missing mobile and e-mail are to be completed, not corrected
    expect(within(panel).getByTestId('customer-form-quality-warnings')).toHaveTextContent('Da completare')
    expect(within(panel).getByTestId('customer-form-quality-warnings')).toHaveTextContent('cellulare, email')
    expect(within(panel).queryByTestId('customer-form-quality-corrections')).toBeNull()
    fireEvent.click(within(panel).getByTestId('customer-form-cancel'))
    await waitFor(() => expect(flyout()).toBeNull())
    const company = await openEdit('C0008')
    expect(within(company).queryByTestId('customer-form-quality')).toBeNull()
  })

  it('reads the issues as objects with their severity, never "[object Object]"', async () => {
    const issues = [{ code: 'invalid_tax_code', severity: 'correction' }, { code: 'missing_email', severity: 'warning' }]
    routes['GET /customers/'] = () => json({ results: [{ ...CUSTOMER, data_quality: { needs_correction: true, issues } }, COMPANY], next: null })
    renderPage()
    const panel = await openEdit()
    expect(within(panel).getByTestId('customer-form-quality-corrections')).toHaveTextContent('Da correggerecodice fiscale non valido')
    expect(within(panel).getByTestId('customer-form-quality-warnings')).toHaveTextContent('Da completareemail')
    expect(within(panel).getByTestId('customer-form-quality')).not.toHaveTextContent('[object Object]')
  })

  it('with the cooperative on, membership is the members\' book\'s: the switch is locked and says why', async () => {
    routes['GET /cooperative/overview/'] = () => json({ cooperative_mode: 'on', enabled: true })
    renderPage()
    const panel = await openEdit()
    const member = field(panel, 'is_member')
    await waitFor(() => expect(member).toBeDisabled())
    expect(panel).toHaveTextContent('Con la cooperativa attiva lo stato di socio si cambia dal libro soci.')
  })

  it('a membership the members\' book refuses stays in the form, with the focus on the switch', async () => {
    routes['PATCH /customers/7/'] = () => json({ code: 'member_book_managed', detail: 'Lo decide il libro soci.', field: 'is_member' }, 409)
    renderPage()
    const panel = await openEdit()
    fireEvent.click(field(panel, 'is_member'))
    clickSave(panel)
    expect(await within(panel).findByTestId('customer-form-error')).toHaveTextContent('Socio: Con la cooperativa attiva lo stato di socio si cambia dal libro soci.')
    expect(writes()).toEqual([expect.objectContaining({ method: 'PATCH', path: '/customers/7/', body: { is_member: false } })])
    expect(field(panel, 'is_member')).toHaveFocus()
  })

  it('with the cooperative off the switch stays free', async () => {
    routes['GET /cooperative/overview/'] = () => json({ cooperative_mode: 'off', enabled: false })
    renderPage()
    const panel = await openEdit()
    await waitFor(() => expect(calls.some((call) => call.path === '/cooperative/overview/')).toBe(true))
    expect(field(panel, 'is_member')).toBeEnabled()
  })

  it('offers the merge of a duplicate to the administrators only', async () => {
    const { unmount } = renderPage()
    const office = await openEdit()
    expect(within(office).queryByTestId('customer-form-merge-open')).toBeNull()
    unmount()
    renderPage(1024, { id: 2, role: 'admin', username: 'e2e.admin' })
    const admin = await openEdit()
    fireEvent.click(within(admin).getByTestId('customer-form-merge-open'))
    expect(await screen.findByTestId('customer-merge-modal')).toHaveTextContent('Unisci un doppione a C0007')
  })

  it('hides the olive trader and oil operator flags from a customer the server sends without their fields', async () => {
    renderPage()
    const panel = await openEdit()
    expect(field(panel, 'is_member')).not.toBeNull()
    expect(field(panel, 'is_olive_trader')).toBeNull()
    expect(field(panel, 'is_oil_operator')).toBeNull()
  })

  it('a tax code of 15 characters stays in the form and nothing is sent (F2)', async () => {
    renderPage()
    const panel = await openEdit()
    type(field(panel, 'tax_code'), 'RSSMRA80A01H501')
    type(field(panel, 'email'), 'mario@example.com')
    clickSave(panel)
    expect(await within(panel).findByTestId('customer-form-error')).toHaveTextContent('Codice fiscale')
    expect(writes()).toEqual([])
    expect(flyout()).not.toBeNull()
    expect(field(panel, 'tax_code')).toHaveFocus()
  })

  it('a new customer\'s fields show no example data: the formats are in the hints', async () => {
    renderPage()
    await screen.findByTestId('customer-row-C0007')
    fireEvent.click(screen.getByTestId('customers-new'))
    const panel = await waitFor(() => {
      expect(flyout()).not.toBeNull()
      return flyout()
    })
    expect(await within(panel).findByText('Vuoto = assegnato automaticamente (il prossimo è C0009)')).toBeInTheDocument()
    for (const example of ['C0001', 'Rossi', 'Mario', 'Carlo', 'RSSMRA80A01H501U', '01234567890', '+39 02 1234567', '+39 333 1234567',
      'mario.rossi@email.it', 'Garibaldi', '12 oppure 12/A', 'Via Roma 1, 00100 Roma', '10093', 'Es. Via Roma 1, Collegno']) {
      expect(within(panel).queryByPlaceholderText(example)).toBeNull()
    }
    expect(within(panel).getByText('16 caratteri (persona) o 11 cifre (società)')).toBeInTheDocument()
    expect(within(panel).getByText('5 cifre')).toBeInTheDocument()
  })

  it('an empty new customer puts the focus on its first field in error, under the list of what to fix', async () => {
    renderPage()
    await screen.findByTestId('customer-row-C0007')
    fireEvent.click(screen.getByTestId('customers-new'))
    const panel = await waitFor(() => {
      expect(flyout()).not.toBeNull()
      return flyout()
    })
    clickSave(panel)
    expect(within(panel).getByTestId('customer-form-error')).toHaveTextContent('Cognome / Ragione sociale: Campo obbligatorio')
    // the number comes before it in the form, but an empty number is allowed
    expect(field(panel, 'last_name')).toHaveFocus()
    expect(writes()).toEqual([])
  })

  it('a missing phone of an edit puts the focus on the phone, the first field of its group', async () => {
    renderPage()
    const panel = await openEdit()
    type(field(panel, 'phone'), '')
    type(field(panel, 'email'), 'mario@example.com')
    clickSave(panel)
    expect(within(panel).getByTestId('customer-form-error')).toHaveTextContent('Contatti')
    expect(field(panel, 'phone')).toHaveFocus()
  })

  it('an edit without tax code and VAT number puts the focus on the tax code, the first field of its group', async () => {
    renderPage()
    const panel = await openEdit()
    type(field(panel, 'tax_code'), '')
    clickSave(panel)
    expect(within(panel).getByTestId('customer-form-error')).toHaveTextContent('Inserire almeno Codice Fiscale o Partita IVA')
    expect(field(panel, 'tax_code')).toHaveFocus()
    expect(writes()).toEqual([])
  })

  for (const [where, customer] of [['an Italian', CUSTOMER], ['a foreign', { ...CUSTOMER, country_code: 'DE', province: '', comune_code: '' }]]) {
    it(`a refusal of the city of ${where} customer shows under the city and focuses it`, async () => {
      routes['GET /customers/'] = () => json({ results: [customer, COMPANY], next: null })
      routes['PATCH /customers/7/'] = () => json({ city: ['Comune non riconosciuto.'] }, 400)
      // the focused commune select opens and scrolls to its option, which jsdom cannot do
      Element.prototype.scrollIntoView = () => {}
      try {
        renderPage()
        const panel = await openEdit()
        type(field(panel, 'email'), 'mario@example.com')
        clickSave(panel)
        expect(await within(panel).findByTestId('customer-form-error')).toHaveTextContent('Comune non riconosciuto.')
        const city = field(panel, 'city')
        expect(city).toHaveAttribute('aria-invalid', 'true')
        expect(city).toHaveAccessibleDescription(/Comune non riconosciuto\./)
        expect(city).toHaveFocus()
        await act(() => new Promise((resolve) => { setTimeout(resolve, 0) }))
      } finally {
        delete Element.prototype.scrollIntoView
      }
    })
  }

  it('shows a saved edit at once: reopened before the reload answers, the form starts from the saved customer', async () => {
    let reads = 0
    const reload = heldAnswer()
    const saved = { ...CUSTOMER, mobile: '+393339990000', version: 4 }
    routes['GET /customers/'] = () => ((reads += 1) === 1 ? json({ results: [CUSTOMER, COMPANY], next: null }) : reload.promise)
    routes['PATCH /customers/7/'] = ({ body }) => json({ ...saved, ...body, version: saved.version + (body.email ? 1 : 0) }, 200, { ETag: '"4"' })
    renderPage()
    const panel = await openEdit()
    type(field(panel, 'mobile'), '+393339990000')
    clickSave(panel)
    await waitFor(() => expect(flyout()).toBeNull())
    await waitFor(() => expect(reads).toBeGreaterThan(1)) // the reload after the save is on its way
    expect(screen.getByTestId('customer-row-C0007')).toHaveTextContent('+393339990000')

    const again = await openEdit()
    expect(field(again, 'mobile')).toHaveValue('+393339990000')
    // its save starts from the version the first one left
    type(field(again, 'email'), 'mario@example.com')
    clickSave(again)
    await waitFor(() => expect(writes()).toHaveLength(2))
    expect(writes()[1]).toMatchObject({ method: 'PATCH', path: '/customers/7/', body: { email: 'mario@example.com' } })
    expect(writes()[1].headers['If-Match']).toBe('"4"')
    await act(async () => reload.send(json({ results: [{ ...saved, email: 'mario@example.com', version: 5 }, COMPANY], next: null })))
  })

  it('a new customer goes without its empty fields; the undo deletes it', async () => {
    routes['POST /customers/'] = ({ body }) => json({ ...body, id: 9, customer_number: 'C0009', version: 1 }, 201)
    renderPage()
    await screen.findByTestId('customer-row-C0007')
    fireEvent.click(screen.getByTestId('customers-new'))
    const panel = await waitFor(() => {
      expect(flyout()).not.toBeNull()
      return flyout()
    })
    expect(await within(panel).findByText(/il prossimo è C0009/)).toBeInTheDocument()
    expect(field(panel, 'is_olive_trader')).not.toBeChecked() // a new customer: the staff may set it
    type(field(panel, 'last_name'), 'Bianchi')
    type(field(panel, 'first_name'), 'Luca')
    type(field(panel, 'tax_code'), 'BNCLCU80A01H501X')
    type(field(panel, 'phone'), '021234567')
    type(field(panel, 'street_name'), 'Garibaldi')
    type(field(panel, 'street_number'), '12')
    fireEvent.click(saveButton(panel))

    await waitFor(() => expect(flyout()).toBeNull())
    const [post] = writes()
    expect(post).toMatchObject({ method: 'POST', path: '/customers/' })
    expect(post.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(post.body).toMatchObject({ last_name: 'Bianchi', first_name: 'Luca', tax_code: 'BNCLCU80A01H501X', street_number: '12' })
    for (const empty of ['email', 'mobile', 'birth_date', 'middle_name', 'customer_number']) expect(post.body).not.toHaveProperty(empty)
    expect(undoStore.getLastAction()).toMatchObject({ type: 'customer_create', description: 'Elimina il cliente C0009', undo: { endpoint: '/customers/9/', method: 'DELETE' } })
  })

  it('hides the undo before while an edit or a new customer is on its way, and gives it back when it is refused', async () => {
    const refusal = () => json({ email: ['Inserisci un indirizzo email valido.'] }, 400)
    const edit = heldAnswer()
    routes['PATCH /customers/7/'] = () => edit.promise
    registerEarlierUndo()
    renderPage()
    const panel = await openEdit()
    type(field(panel, 'email'), 'mario@example.com')
    fireEvent.click(saveButton(panel))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(undoStore.getLastAction()).toBeNull()
    await act(async () => edit.send(refusal()))
    expect(await within(panel).findByTestId('customer-form-error')).toBeInTheDocument()
    expect(earlierUndoIsBack()).toBe(true)
  })

  it('a refusal of the server stays in the form with the field, and leaves no undo', async () => {
    routes['PATCH /customers/7/'] = () => json({ email: ['Inserisci un indirizzo email valido.'] }, 400)
    renderPage()
    const panel = await openEdit()
    type(field(panel, 'email'), 'mario@example.com')
    clickSave(panel)
    expect(await within(panel).findByTestId('customer-form-error')).toHaveTextContent('Inserisci un indirizzo email valido.')
    expect(undoStore.getLastAction()).toBeNull()
    expect(flyout()).not.toBeNull()
    expect(field(panel, 'email')).toHaveFocus()
  })

  it('a number another customer has is refused under «Numero cliente», from the code of the 409', async () => {
    routes['PATCH /customers/7/'] = () => json({ detail: 'Numero cliente già usato: scegline un altro.', code: 'customer_number_taken',
      field: 'customer_number' }, 409)
    renderPage()
    const panel = await openEdit()
    const number = field(panel, 'customer_number')
    type(number, 'C0008')
    fireEvent.click(saveButton(panel))

    expect(await within(panel).findByTestId('customer-form-error')).toHaveTextContent('Il server ha rifiutato alcuni campi.')
    expect(number).toHaveAttribute('aria-invalid', 'true')
    const described = (number.getAttribute('aria-describedby') || '').split(' ').map((id) => document.getElementById(id))
    expect(described.find((element) => element?.id.endsWith('-error'))).toHaveTextContent('Numero cliente già usato da un altro cliente: scegline un altro.')
    expect(writes()).toMatchObject([{ method: 'PATCH', body: { customer_number: 'C0008' } }])
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('a cell sends its field with If-Match; a wrong phone is refused before any request', async () => {
    routes['PATCH /customers/7/'] = ({ body }) => json({ ...CUSTOMER, ...body, version: 4 })
    renderPage(1440)
    const row = await screen.findByTestId('customer-row-C0007')
    fireEvent.click(within(row).getByTestId('customer-inline-mobile'))
    type(await within(row).findByTestId('customer-inline-input-mobile'), '12345')
    fireEvent.click(within(row).getByTestId('customer-inline-save'))
    expect(await within(row).findByTestId('customer-inline-error')).toHaveTextContent('Numero non valido')
    expect(writes()).toEqual([])

    type(within(row).getByTestId('customer-inline-input-mobile'), '+393337654321')
    fireEvent.click(within(row).getByTestId('customer-inline-save'))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toMatchObject({ method: 'PATCH', path: '/customers/7/', body: { mobile: '+393337654321' } })
    expect(writes()[0].headers['If-Match']).toBe('"3"')
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ undo: { body: { mobile: '' }, ifMatch: 4 } }))
  })
})

describe('offline', () => {
  it('an edit waits on the device with the changed field only, shown in the row; deleting is disabled', async () => {
    renderUi(<ConnectivityProvider user={OFFICE}><CustomersPage user={OFFICE} /></ConnectivityProvider>)
    await screen.findByTestId('customer-row-C0007')
    act(() => resetNetworkForTests({ browserOnline: false }))

    const panel = await openEdit()
    expect(within(panel).getByTestId('customer-form-offline')).toBeInTheDocument()
    // the members' book may decide it, and offline the form cannot know: the switch waits for the network
    expect(field(panel, 'is_member')).toBeDisabled()
    expect(panel).toHaveTextContent('Si cambia con la rete: con la cooperativa attiva lo decide il libro soci.')
    type(field(panel, 'mobile'), '+393339990000')
    fireEvent.click(saveButton(panel))
    await waitFor(() => expect(flyout()).toBeNull())
    expect(writes()).toEqual([])
    const toast = await screen.findByTestId('toast')
    expect(toast).toHaveAttribute('data-toast-color', 'yellow')
    expect(toast).toHaveTextContent('Modifica del cliente C0007 salvata su questo dispositivo')
    expect(undoStore.getLastAction()).toBeNull()

    const [item] = await objectStore('outbox').getAll()
    expect(item).toMatchObject({ type: 'customer.update', personal: true, request: { method: 'PATCH', path: '/customers/7/', ifMatch: 3, body: { mobile: '+393339990000' } } })
    expect(JSON.stringify(item)).not.toMatch(/Rossi|Mario|RSSMRA/)

    const row = await screen.findByTestId('customer-row-C0007')
    expect(await within(row).findByTestId('row-sync-pending')).toBeInTheDocument()
    expect(row).toHaveTextContent('+393339990000')
    expect(within(row).getByTestId('customer-delete')).toHaveAttribute('aria-disabled', 'true')
  })
})

describe('a delete the server refuses', () => {
  it('says which records keep the customer', async () => {
    routes['DELETE /customers/7/'] = () => json({ detail: 'Il cliente ha pesate', code: 'customer_in_use', related: ['credits', 'weighings'] }, 409)
    renderPage()
    const row = await screen.findByTestId('customer-row-C0007')
    fireEvent.click(within(row).getByTestId('customer-delete'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    expect(await screen.findByTestId('customers-action-error'))
      .toHaveTextContent('Il cliente ha registrazioni collegate e non si può eliminare: crediti, pesate.')
  })
})

describe('the address search', () => {
  const openNew = async () => {
    renderPage()
    await screen.findByTestId('customer-row-C0007')
    fireEvent.click(screen.getByTestId('customers-new'))
    return waitFor(() => {
      expect(flyout()).not.toBeNull()
      return flyout()
    })
  }
  const suggestion = { display: 'Via Roma 1, 70121 Bari BA', street_type: 'Via', street_name: 'Roma', street_number: '1', city: 'Bari', postal_code: '70121', province: 'BA', comune_code: '072006' }

  it('waits for the typing to pause, and after a busy answer tries once more without saying anything', async () => {
    const answered = []
    routes['GET /address/suggestions/'] = () => {
      answered.push(Date.now())
      return answered.length === 1
        ? json({ detail: 'Troppe ricerche', code: 'address_lookup_busy' }, 429, { 'Retry-After': '1' })
        : json([suggestion])
    }
    const panel = await openNew()
    const typedAt = Date.now()
    type(field(panel, 'address_search'), 'Via Roma 1 Bari')
    expect(await within(panel).findByText('Via Roma 1, 70121 Bari BA')).toBeInTheDocument()
    expect(answered).toHaveLength(2)
    expect(answered[0] - typedAt).toBeGreaterThanOrEqual(950) // a second after the last keystroke
    expect(answered[1] - answered[0]).toBeGreaterThanOrEqual(950) // and the Retry-After between the two
    expect(panel).not.toHaveTextContent('Troppe ricerche')
  })

  it('says when the address service does not answer', async () => {
    routes['GET /address/suggestions/'] = () => json({ detail: 'Il servizio non risponde', code: 'address_lookup_failed' }, 502)
    const panel = await openNew()
    type(field(panel, 'address_search'), 'Via Roma 1 Bari')
    expect(await within(panel).findByText("Il servizio degli indirizzi non risponde: scrivi l'indirizzo a mano.")).toBeInTheDocument()
  })
})

describe('a new customer offline', () => {
  it('waits on the device as a provisional row at the top of the list, before the numbered ones', async () => {
    const many = Array.from({ length: 40 }, (_, index) => ({ ...CUSTOMER, id: 100 + index, customer_number: `C${String(100 + index).padStart(4, '0')}` }))
    installApi({ 'GET /customers/': () => json({ results: many, next: null }) })
    renderUi(<ConnectivityProvider user={OFFICE}><CustomersPage user={OFFICE} /></ConnectivityProvider>)
    await screen.findByTestId('customer-row-C0100')
    fireEvent.click(screen.getByTestId('customers-new'))
    const panel = await waitFor(() => {
      expect(flyout()).not.toBeNull()
      return flyout()
    })
    // offline once the form has read the next number (an answer would say the network is back)
    await within(panel).findByText(/il prossimo è C0009/)
    act(() => resetNetworkForTests({ browserOnline: false }))
    expect(await within(panel).findByTestId('customer-form-offline')).toBeInTheDocument()
    type(field(panel, 'last_name'), 'Rete')
    type(field(panel, 'first_name'), 'Offline')
    type(field(panel, 'tax_code'), 'BNCLCU80A01H501X')
    type(field(panel, 'phone'), '021234567')
    type(field(panel, 'street_name'), 'Garibaldi')
    type(field(panel, 'street_number'), '7')
    fireEvent.click(saveButton(panel))
    await waitFor(() => expect(flyout()).toBeNull())
    const provisional = await screen.findByTestId('customer-row-provisional')
    expect(provisional).toHaveTextContent('Offline')
    expect(writes()).toEqual([])
  })
})

describe('deleting', () => {
  it('asks with the focus on "Annulla", deletes online, and registers no undo (UX-4)', async () => {
    routes['DELETE /customers/7/'] = () => ({ ok: true, status: 204, headers: headers(), json: async () => null })
    undoStore.setLastAction({ type: 'customer_create', customerId: 7, undo: { endpoint: '/customers/7/', method: 'DELETE' } })
    renderPage()
    const row = await screen.findByTestId('customer-row-C0007')
    fireEvent.click(within(row).getByTestId('customer-delete'))

    const cancel = await screen.findByTestId('confirmModalCancelButton')
    expect(screen.getByText('Eliminare il cliente C0007?')).toBeInTheDocument()
    await waitFor(() => expect(document.activeElement).toBe(cancel))
    expect(cancel).toHaveTextContent('Annulla')
    expect(writes()).toEqual([])

    fireEvent.click(screen.getByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(writes()).toEqual([expect.objectContaining({ method: 'DELETE', path: '/customers/7/' })]))
    // the undo of the creation of a customer that is gone is gone too; no "recreate"
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
  })

  // the delete from the ⋯ menu of a row, and the question it asks
  async function deleteFromMenu(row) {
    expect(within(row).getByTestId('customer-edit')).toBeInTheDocument()
    expect(within(row).queryByTestId('customer-delete')).toBeNull()
    fireEvent.click(within(row).getByTestId('data-table-row-menu'))
    const item = screen.getByTestId('customer-delete')
    expect(item).toHaveAttribute('role', 'menuitem')
    expect(item).toHaveTextContent('Elimina')
    fireEvent.click(item)
    expect(await screen.findByText('Eliminare il cliente C0007?')).toBeInTheDocument()
    expect(writes()).toEqual([])
  }

  it('on a phone keeps the delete of a card in its ⋯ menu, away from "Modifica"', async () => {
    renderPage(412)
    await deleteFromMenu(await screen.findByTestId('customer-row-C0007'))
  })

  it('offline says in the ⋯ menu why the delete cannot run, and says nothing online', async () => {
    window.innerWidth = 412
    renderUi(<ConnectivityProvider user={OFFICE}><CustomersPage user={OFFICE} /></ConnectivityProvider>)
    const row = await screen.findByTestId('customer-row-C0007')
    fireEvent.click(within(row).getByTestId('data-table-row-menu'))
    expect(screen.getByTestId('customer-delete')).toHaveTextContent(/^Elimina$/)
    expect(screen.queryByTestId('customer-delete-reason')).toBeNull()
    fireEvent.click(within(row).getByTestId('data-table-row-menu'))
    await waitFor(() => expect(screen.queryByTestId('customer-delete')).toBeNull())

    act(() => resetNetworkForTests({ browserOnline: false }))
    fireEvent.click(within(row).getByTestId('data-table-row-menu'))
    const item = await screen.findByTestId('customer-delete')
    expect(item).toBeDisabled()
    expect(item).toHaveAccessibleName('Elimina')
    expect(item).toHaveAccessibleDescription('Non disponibile offline')
    expect(screen.getByTestId('customer-delete-reason')).toHaveTextContent('Non disponibile offline')
  })

  it('on a tablet in touch mode keeps the delete of a row in its ⋯ menu', async () => {
    window.localStorage.setItem(TOUCH_MODE_STORAGE_KEY, 'on')
    try {
      renderPage(1280)
      await deleteFromMenu(await screen.findByTestId('customer-row-C0007'))
    } finally {
      window.localStorage.removeItem(TOUCH_MODE_STORAGE_KEY)
    }
  })

  it('with a mouse keeps the delete an icon in the row, named by its tooltip', async () => {
    renderPage(1440)
    const row = await screen.findByTestId('customer-row-C0007')
    expect(within(row).getByTestId('customer-delete')).toHaveAccessibleName('Elimina')
    expect(within(row).queryByTestId('data-table-row-menu')).toBeNull()
  })
})

describe('the link of a notification', () => {
  const searchBox = () => screen.getByTestId('data-table-search')
  const pointAt = (id, type = 'customer') => act(() => focus.set({ type, page: 'customers', id }))
  afterEach(() => vi.useRealTimers())

  it('searches the registry for the customer and marks its row, then releases the target 6 s later', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderPage()
    await screen.findByTestId('customer-row-C0008')
    pointAt(7)
    await waitFor(() => expect(searchBox()).toHaveValue('C0007'))
    await waitFor(() => expect(screen.queryByTestId('customer-row-C0008')).toBeNull())
    const row = screen.getByTestId('customer-row-C0007')
    expect(row.style.background).toBe('var(--app-selection)')
    expect(focus.get()).not.toBeNull()

    act(() => { vi.advanceTimersByTime(6000) })
    await waitFor(() => expect(focus.get()).toBeNull())
    await waitFor(() => expect(screen.getByTestId('customer-row-C0007').style.background).toBe(''))
  })

  it('searches again for a later notification about the same customer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderPage()
    await screen.findByTestId('customer-row-C0008')
    pointAt(7)
    await waitFor(() => expect(searchBox()).toHaveValue('C0007'))
    act(() => { vi.advanceTimersByTime(6000) })
    await waitFor(() => expect(focus.get()).toBeNull())

    fireEvent.change(searchBox(), { target: { value: '' } })
    expect(await screen.findByTestId('customer-row-C0008')).toBeInTheDocument()
    pointAt(7)
    await waitFor(() => expect(searchBox()).toHaveValue('C0007'))
    await waitFor(() => expect(screen.queryByTestId('customer-row-C0008')).toBeNull())
  })

  it('waits for a customer the list does not have yet, and finds it once a reload brings it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderPage()
    await screen.findByTestId('customer-row-C0008')
    pointAt(9)
    act(() => { vi.advanceTimersByTime(6000) })
    expect(focus.get()).toEqual({ type: 'customer', page: 'customers', id: 9 })
    expect(searchBox()).toHaveValue('')

    const created = { ...CUSTOMER, id: 9, version: 1, customer_number: 'C0009', first_name: 'Anna', last_name: 'Bianchi', full_name: 'Anna Bianchi' }
    routes['GET /customers/'] = () => json({ results: [CUSTOMER, COMPANY, created], next: null })
    act(() => { window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'customer.created', id: 9 } })) })
    await waitFor(() => expect(searchBox()).toHaveValue('C0009'))
    expect((await screen.findByTestId('customer-row-C0009')).style.background).toBe('var(--app-selection)')
  })

  it('leaves alone the targets of other pages', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderPage()
    await screen.findByTestId('customer-row-C0008')
    pointAt(7, 'weighing')
    act(() => { vi.advanceTimersByTime(6000) })
    expect(searchBox()).toHaveValue('')
    expect(screen.getByTestId('customer-row-C0007').style.background).toBe('')
    expect(focus.get()).toEqual({ type: 'weighing', page: 'customers', id: 7 })
  })
})

describe('"Modifica" of an operation the outbox could not send', () => {
  const failed = (type, path, body, customer) => ({ id: `op-${type}`, type, state: 'failed', label: { params: { customer } }, request: { method: type === 'customer.create' ? 'POST' : 'PATCH', path, body } })
  const openedForm = () => waitFor(() => {
    expect(flyout()).not.toBeNull()
    return flyout()
  })

  it('opens the form again with what was sent, and stops when the page goes', async () => {
    const { unmount } = renderPage()
    await screen.findByTestId('customer-row-C0007')
    act(() => outboxEditorFor('customer.update')(failed('customer.update', '/customers/7/', { mobile: '+393339990000' }, 'C0007')))
    const edit = await openedForm()
    expect(field(edit, 'mobile')).toHaveValue('+393339990000')
    expect(field(edit, 'last_name')).toHaveValue('Rossi')
    fireEvent.click(within(edit).getByText('Annulla'))
    await waitFor(() => expect(flyout()).toBeNull())

    act(() => outboxEditorFor('customer.create')(failed('customer.create', '/customers/', { last_name: 'Rete', first_name: 'Offline' })))
    const create = await openedForm()
    expect(field(create, 'last_name')).toHaveValue('Rete')
    expect(field(create, 'first_name')).toHaveValue('Offline')

    unmount()
    expect(outboxEditorFor('customer.update')).toBeNull()
    expect(outboxEditorFor('customer.create')).toBeNull()
  })

  it('says when the customer of the operation is not in the list', async () => {
    renderPage()
    await screen.findByTestId('customer-row-C0007')
    act(() => outboxEditorFor('customer.update')(failed('customer.update', '/customers/99/', { mobile: '+393339990000' }, 'C0099')))
    expect(await screen.findByTestId('toast')).toHaveTextContent("Il cliente C0099 non è nell'elenco: aggiorna l'elenco e riprova.")
    expect(flyout()).toBeNull()
  })
})
