import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const toasts = []
vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))
// the picker searches the customers on the server: a button that picks C0007 is enough here
vi.mock('../../../components/CustomerComboBox', () => ({
  default: ({ onChange, 'data-test-subj': subj }) => <button type="button" data-test-subj={subj} onClick={() => onChange(7)}>pick</button>,
}))

import EInvoicesPage from '../../../pages/EInvoicesPage'
import i18n from '../../../i18n'
import { ROUTES } from '../../../routes'
import CustomerEInvoicePanel, { customerEInvoiceTab } from '../CustomerEInvoicePanel'
import EInvoicingPolicyPanel from '../EInvoicingPolicyPanel'
import MillEInvoiceDataPanel from '../MillEInvoiceDataPanel'
import RtDocumentFlyout from '../RtDocumentFlyout'
import { linesFromDraft, validateLines } from '../FreeLinesEditor'
import { codeText, decimalText, divideDecimal, errorDetails, itemText, parsePrice, parseQuantity, parseRate } from '../einvoicingApi'
import { ApiError } from '../../../lib/api'

// WG-F (docs/specs/parere-ondata-g.md §3): the e-invoices page with its tabs and lists, the draft
// flyout (checks, header, lines, generation), a generated invoice (XML, sent by hand, receipts), the
// administrators' credit note, the new drafts of every source, the SdI receipts' upload, the RT
// document, the customer's and the mill's FatturaPA data, the e-invoicing policy, the texts of the
// refusals and the warnings of §3.9.
const office = { id: 3, role: 'office' }
const admin = { id: 1, role: 'admin' }
const tablet = { id: 4, role: 'tablet' }
const response = (body, status = 200, headers = {}) => ({
  ok: status < 400, status, headers: new Headers(headers), json: async () => body, blob: async () => new Blob(['<xml/>']),
})
const page = (results) => ({ count: results.length, page: 1, page_size: 25, results })

function Location() {
  const location = useLocation()
  return <span data-test-subj="location">{`${location.pathname}${location.search}`}</span>
}
const wrap = (node, path = '/einvoices') => render(
  <EuiProvider colorMode="light">
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="*" element={<>{node}<Location /></>} /></Routes>
    </MemoryRouter>
  </EuiProvider>,
)

// a fetch answering by "METHOD path?query" (regex) or path prefix; `writes` collects the writes
function server(routes) {
  const writes = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') {
      const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData
      writes.push({ method, path: full, headers: init.headers || {}, body: isForm ? init.body : init.body ? JSON.parse(init.body) : null, form: isForm })
    }
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? full.startsWith(pattern) : pattern.test(`${method} ${full}`)) {
        const value = typeof answer === 'function' ? answer({ method, path: full, init }) : answer
        if (value && value.__raw) return value.__raw
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  const reads = () => fetchMock.mock.calls.filter(([, init = {}]) => !init.method || init.method === 'GET').map(([url]) => String(url).replace(/^.*\/api\/v1/, ''))
  return { fetchMock, writes, reads }
}

const BRIEF = {
  id: 5, document_type: 'TD01', source: 'partita', status: 'draft', self_invoice: false, series: 'A', year: null, number: null, number_text: null,
  issued_on: null, customer_id: 7, customer_number: 'C0007', customer_name: 'Oleificio Cliente S.r.l.', taxable_amount: '100.00', vat_amount: '4.00',
  total_amount: '104.00', stamp_duty_amount: null, file_name: '', sdi_id: '', fiscal_document_id: null, corrects_id: null,
  created_at: '2026-11-25T09:00:00+01:00', generated_at: null, sent_at: null, courtesy_copy_required: false, courtesy_copy_done_at: null, vat_included: true,
}
const LINE = {
  id: 11, line_number: 1, kind: 'charge', description: 'Molitura - partita n. 12 (2026/27)', quantity: '520.000', unit_of_measure: 'kg',
  unit_price: '0.19230769', total_price: '100.00', amount_gross: '104.00', vat_rate: '4.00', vat_nature: '', ticket_id: 31, queue_number: 12,
  charge_id: 4, delivery_note_id: null, settled_in_oil: false, other_data: [],
}
const detail = (fields = {}) => ({
  ...BRIEF, prices_include_vat: true, schema_version: '', spec_version: '', transmission_progressive: '', stamp_duty: { virtual: false, amount: null },
  summary: [{ vat_rate: '4.00', nature: '', taxable: '100.00', vat: '4.00', gross: '104.00' }], lines: [LINE], ticket_ids: [31], byproduct_sale_id: null,
  notes: '', payment_method: '', payment_due_date: null, certification_override_reason: '', fiscal_document: null, corrects: null, credit_notes: [],
  replaces: null, replaced_by: [], recipient_snapshot: null, created_by: 'e2e.office', generated_by: null, sent_by: null, rejected_at: null,
  discarded_at: null, discarded_by: null, discard_reason: '', courtesy_copy_done_by: null, transmissions: [], receipts: [],
  retention: { years: 10, until: null, legal_preservation: 'external' },
  actions: ['edit', 'delete', 'checks', 'generate', 'refresh'],
  checks: { errors: [], warnings: [], schema_version: '1.2.3' },
  ...fields,
})
const GENERATED = detail({
  status: 'generated', year: 2026, number: 1, number_text: 'A/1', issued_on: '2026-11-25', file_name: 'IT01234567897_00001.xml', schema_version: '1.2.3',
  spec_version: '1.9.1', fiscal_document_id: 40, fiscal_document: { id: 40, kind: 'invoice', number: 'A/1', issued_on: '2026-11-25', amount: '104.00', voided: false, certifies: false },
  recipient_snapshot: { channel: { recipient_code: 'M5UXCR1', pec: '' }, courtesy_copy: false },
  transmissions: [{ id: 2, file_name: 'IT01234567897_00001.xml', progressive: '00001', schema_version: '1.2.3', spec_version: '1.9.1', sha256: 'ab',
    generated_at: '2026-11-25T10:00:00+01:00', generated_by: 'e2e.office', sent_at: null, sdi_id: '', current: true }],
  retention: { years: 10, until: '2036-11-25', legal_preservation: 'external' },
  actions: ['download', 'mark_sent', 'import_receipt', 'pdf'], checks: undefined,
})
const SERIES = [
  { code: 'A', description: 'Fatture', self_invoice: false, document_types: ['TD01', 'TD02', 'TD04', 'TD24'], is_active: true },
  { code: 'AF', description: 'Autofatture', self_invoice: true, document_types: ['TD01'], is_active: true },
]
const TABLES = {
  date: '2026-11-25', schema_version: '1.2.3', spec_version: '1.9.1',
  fiscal_regimes: [{ code: 'RF01', description: 'Ordinario', verified: true }, { code: 'RF04', description: 'Agricoltura', verified: true }],
  vat_natures: [{ code: 'N1', description: 'Escluse ex art. 15', stamp_duty: true, verified: false }, { code: 'N2.2', description: 'Non soggette', stamp_duty: true, verified: false }],
  legal_references: [], payment_methods: [],
}

beforeEach(() => {
  toasts.length = 0
  i18n.changeLanguage('it')
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('e-invoicing helpers', () => {
  it('keep the decimals as strings with their places, and divide with integers', () => {
    expect(decimalText('12,5', 2)).toBe('12.5')
    expect(decimalText('12.555', 2)).toBeNull()
    expect(parsePrice('0.19230769')).toBe('0.19230769')
    expect(parsePrice('0.192307691')).toBeNull()
    expect(parseQuantity('0')).toBeNull()
    expect(parseQuantity('2,500')).toBe('2.500')
    expect(parseRate('101')).toBeNull()
    expect(parseRate('4')).toBe('4')
    // 3 units at a gross 104.00: the unit price at 8 decimals gives the same cents back
    expect(divideDecimal('104.00', '3.000')).toBe('34.66666667')
    expect(divideDecimal('104.00', '0')).toBeNull()
  })

  it('translate the refusals and the warnings of §3.9 with their data, never the server detail', () => {
    expect(codeText('customer_data_incomplete', { fields: ['postal_code', 'province'] })).toBe('Dati del cliente incompleti: mancano CAP, Provincia.')
    expect(codeText('invoice_late', { days: 13, term_days: 12 })).toBe('Fattura in ritardo: 13 giorni dall\'operazione, il termine è 12.')
    expect(codeText('deferred_late', { deadline: '2026-12-15' })).toBe('Fattura differita in ritardo: il termine era il 15/12/26.')
    expect(codeText('einvoice_rejected', { error_codes: ['00305', '00311'] })).toContain('00305, 00311')
    expect(codeText('document_not_linkable')).toContain('non certifica')
    expect(itemText({ code: 'unknown_code', detail: 'Testo del server' })).toBe('Testo del server')
    const schema = new ApiError('x', 400, { code: 'schema_invalid', errors: [{ code: 'xsd', path: 'FatturaElettronicaBody/DatiGenerali', message: 'Manca Numero.' }] })
    expect(errorDetails(schema)).toEqual(['FatturaElettronicaBody/DatiGenerali: Manca Numero.'])
    i18n.changeLanguage('en')
    expect(codeText('mill_fiscal_data_missing', { fields: ['fiscal_regime_code', 'seat_postal_code'] })).toBe('The mill\'s fiscal data miss in the settings: Tax regime, Seat postal code.')
  })

  it('read and validate the free lines: gross ones keep their total, a zero rate needs its nature', () => {
    const lines = linesFromDraft({
      prices_include_vat: true,
      lines: [
        { kind: 'free', description: 'Servizio', quantity: '3.000', unit_of_measure: 'pz', unit_price: '33.33333333', amount_gross: '104.00', vat_rate: '4.00', vat_nature: '', delivery_note_id: null },
        { kind: 'stamp_duty', description: 'Rimborso imposta di bollo', quantity: null, unit_price: '2.00', amount_gross: '2.00', vat_rate: '0.00', vat_nature: 'N1' },
      ],
    })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ description: 'Servizio', quantity: '3', unit: 'pz', unit_price: '34.66666667', vat_rate: '4' })
    const t = i18n.t.bind(i18n)
    const zero = { ...lines[0], key: 'z', vat_rate: '0', vat_nature: '' }
    expect(validateLines([zero], t).errors.z.vat_nature).toBe('Aliquota zero: scegli la natura IVA.')
    expect(validateLines([{ ...zero, vat_nature: 'N2.2' }], t).body).toEqual([
      { description: 'Servizio', quantity: '3', unit: 'pz', unit_price: '34.66666667', vat_rate: '0', vat_nature: 'N2.2' },
    ])
    expect(validateLines([], t).errors._lines).toBe('Indica almeno una riga.')
  })
})

describe('EInvoicesPage', { timeout: 30_000 }, () => {
  it('is the route of the staff, with its tabs, the manual notice and the drafts first', async () => {
    const route = ROUTES.find((item) => item.id === 'einvoices')
    expect(route.Component).toBe(EInvoicesPage)
    const { reads } = server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
    ])
    wrap(<EInvoicesPage user={office} />)
    expect(within(screen.getByTestId('einvoice-page')).getByRole('heading', { name: 'Fatture elettroniche', level: 1 })).toBeInTheDocument()
    expect(['drafts', 'issued', 'rejected', 'all'].map((id) => screen.getByTestId(`einvoice-tab-${id}`).textContent))
      .toEqual(['Bozze', 'Emesse e inviate', 'Esiti e scarti', 'Tutte'])
    expect(screen.getByTestId('einvoice-manual-notice')).toHaveTextContent('non invia nulla')
    const row = await screen.findByTestId('einvoice-row-5')
    expect(row).toHaveTextContent('Bozza n. 5')
    expect(row).toHaveTextContent('C0007 · Oleificio Cliente S.r.l.')
    expect(within(row).getByTestId('einvoice-row-total')).toHaveTextContent('104,00')
    expect(within(row).getByTestId('einvoice-row-status')).toHaveTextContent('Bozza')
    expect(reads()).toContain('/einvoices/?page=1&page_size=25&status=draft')

    fireEvent.click(screen.getByTestId('einvoice-tab-issued'))
    await waitFor(() => expect(reads()).toContain('/einvoices/?page=1&page_size=25&status=generated%2Csent%2Cdelivered%2Cissued_not_delivered'))
    expect(screen.getByTestId('location')).toHaveTextContent('/einvoices?tab=issued')
    fireEvent.click(screen.getByTestId('einvoice-filter-courtesy'))
    await waitFor(() => expect(reads().some((path) => path.includes('courtesy_copy=pending'))).toBe(true))
    expect(screen.getByTestId('einvoice-new-open')).toBeInTheDocument()
    expect(screen.getByTestId('einvoice-receipts-open')).toBeInTheDocument()
    expect(screen.getByTestId('einvoice-rt-open')).toBeInTheDocument()
  })

  it('says when the list cannot be read, and never shows it as empty', async () => {
    server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?/, [{ detail: 'Errore interno' }, 500]],
    ])
    wrap(<EInvoicesPage user={office} />)
    expect(await screen.findByTestId('einvoice-list-error')).toBeInTheDocument()
    expect(screen.queryByText('Nessuna bozza.')).toBeNull()
    expect(screen.queryByTestId('einvoice-table')).toBeNull()
  })

  it('downloads the selected files in one ZIP named for the SdI', async () => {
    const createObjectURL = vi.fn(() => 'blob:zip')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const { writes } = server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?/, page([{ ...BRIEF, status: 'generated', number_text: 'A/1', file_name: 'IT01234567897_00001.xml' }])],
      [/^POST \/einvoices\/export-zip\//, { __raw: response(null, 200, { 'Content-Disposition': 'attachment; filename="IT01234567897_00002.zip"' }) }],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?tab=issued')
    const row = await screen.findByTestId('einvoice-row-5')
    expect(screen.getByTestId('einvoice-export-zip')).toBeDisabled()
    fireEvent.click(within(row).getByRole('checkbox'))
    fireEvent.click(screen.getByTestId('einvoice-export-zip'))
    await waitFor(() => expect(click).toHaveBeenCalled())
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/einvoices/export-zip/', body: { ids: [5] } })
    expect(toasts.map((toast) => toast.title)).toContain('Archivio IT01234567897_00002.zip scaricato con 1 fattura.')
  })
})

describe('the draft flyout', { timeout: 30_000 }, () => {
  it('shows the checks that block the generation, saves the header and generates after a confirmation', async () => {
    let current = detail({ checks: { errors: [{ status: 400, code: 'customer_data_incomplete', detail: 'Dati del cliente incompleti.', fields: ['postal_code'], customer_id: 7 }],
      warnings: [{ code: 'courtesy_copy_required', severity: 'warning' }], schema_version: '1.2.3' } })
    const { writes } = server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/5\/checks\//, () => ({ errors: [], warnings: [], schema_version: '1.2.3' })],
      [/^GET \/einvoices\/5\//, () => current],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
      [/^PATCH \/einvoices\/5\//, ({ init }) => {
        current = detail({ notes: JSON.parse(init.body).notes, checks: { errors: [], warnings: [], schema_version: '1.2.3' } })
        return { ...current, warnings: [] }
      }],
      [/^POST \/einvoices\/5\/generate\//, () => {
        current = { ...GENERATED, warnings: [{ code: 'invoice_late', severity: 'warning', days: 13, term_days: 12 }], linked_payment_ids: [77] }
        return current
      }],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    expect(await within(flyout).findByTestId('einvoice-checks-errors')).toHaveTextContent('Dati del cliente incompleti: mancano CAP.')
    expect(within(flyout).getByTestId('einvoice-checks-warnings')).toHaveTextContent('Consegna al cliente la copia di cortesia.')
    expect(within(flyout).getByTestId('einvoice-generate')).toBeDisabled()
    expect(within(flyout).getByTestId('einvoice-line-row-1')).toHaveTextContent('520 kg')
    expect(within(flyout).getByTestId('einvoice-summary')).toHaveTextContent('100,00')

    // the header: only what changed, with an Idempotency-Key
    fireEvent.change(within(flyout).getByTestId('einvoice-form-notes'), { target: { value: 'Molitura campagna 2026/27' } })
    expect(within(flyout).getByTestId('einvoice-generate')).toBeDisabled() // unsaved changes first
    fireEvent.click(within(flyout).getByTestId('einvoice-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'PATCH', path: '/einvoices/5/', body: { notes: 'Molitura campagna 2026/27' } })
    expect(writes[0].headers['Idempotency-Key']).toBeTruthy()
    expect(await within(flyout).findByTestId('einvoice-checks-ok')).toBeInTheDocument()

    // the generation: confirmed, with the payments of the partite
    await waitFor(() => expect(within(flyout).getByTestId('einvoice-generate')).not.toBeDisabled())
    fireEvent.click(within(flyout).getByTestId('einvoice-generate'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1]).toMatchObject({ method: 'POST', path: '/einvoices/5/generate/', body: { link_payments: true } })
    expect(writes[1].headers['Idempotency-Key']).toBeTruthy()
    // the outcome in the flyout: a toast would cover its footer
    expect(await within(flyout).findByTestId('einvoice-action-done')).toHaveTextContent('Fattura A/1 generata, collegata a 1 incasso.')
    expect(toasts).toEqual([])
    expect(within(flyout).getByTestId('einvoice-status')).toHaveTextContent('Generata')
    expect(within(flyout).getByTestId('einvoice-warnings')).toHaveTextContent('Fattura in ritardo: 13 giorni')
    expect(within(flyout).getByTestId('einvoice-file-name')).toHaveTextContent('IT01234567897_00001.xml')
    expect(within(flyout).queryByTestId('einvoice-save')).toBeNull()
  })

  it('asks before deleting a draft, with the focus on Annulla', async () => {
    const { writes } = server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/5\//, detail()],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
      [/^DELETE \/einvoices\/5\//, { __raw: { ok: true, status: 204, headers: new Headers(), json: async () => null } }],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    fireEvent.click(await within(flyout).findByTestId('einvoice-delete'))
    const cancel = await screen.findByTestId('confirmModalCancelButton')
    await waitFor(() => expect(document.activeElement).toBe(cancel))
    fireEvent.click(cancel)
    expect(writes).toEqual([])
    fireEvent.click(within(flyout).getByTestId('einvoice-delete'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'DELETE', path: '/einvoices/5/' })
    await waitFor(() => expect(screen.queryByTestId('einvoice-flyout')).toBeNull())
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/einvoices$/)
  })

  it('names the invoice a partita is already in, and opens it', async () => {
    server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/5\//, detail()],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
      [/^POST \/einvoices\/5\/refresh\//, [{ detail: 'La partita è già in una fattura elettronica.', code: 'already_invoiced', ticket_id: 31, einvoice_id: 9, status: 'sent' }, 409]],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    fireEvent.click(await within(flyout).findByTestId('einvoice-refresh'))
    expect(await within(flyout).findByTestId('einvoice-action-error')).toHaveTextContent('È già in una fattura elettronica (Inviata).')
    fireEvent.click(within(flyout).getByTestId('einvoice-open-other'))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('einvoice=9'))
  })
})

describe('a generated e-invoice', { timeout: 30_000 }, () => {
  it('downloads its XML, is marked sent with the SdI id and takes its receipt', async () => {
    const createObjectURL = vi.fn(() => 'blob:xml')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    let current = GENERATED
    const { writes, reads } = server([
      [/^GET \/einvoices\/5\/xml\//, { __raw: response(null, 200, { 'Content-Disposition': 'attachment; filename="IT01234567897_00001.xml"' }) }],
      [/^GET \/einvoices\/5\//, () => current],
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?/, page([{ ...BRIEF, status: 'generated' }])],
      [/^POST \/einvoices\/5\/mark-sent\//, () => {
        current = { ...GENERATED, status: 'sent', sdi_id: '4410325', actions: ['download', 'import_receipt', 'pdf'] }
        return current
      }],
      [/^POST \/einvoices\/receipts\//, () => {
        current = { ...GENERATED, status: 'issued_not_delivered', courtesy_copy_required: true, actions: ['download', 'pdf', 'credit_note', 'courtesy_copy'],
          receipts: [{ id: 8, kind: 'MC', sdi_id: '4410325', received_at: '2026-11-25T11:00:00+01:00', imported_at: '2026-11-25T11:05:00+01:00',
            imported_by: 'e2e.office', errors: [], transmission_id: 2, file_id: 3 }] }
        return [{ results: [{ ok: true, receipt: current.receipts[0], einvoice: { ...BRIEF, status: 'issued_not_delivered', number_text: 'A/1', issued_on: '2026-11-25' },
          warnings: [{ code: 'courtesy_copy_required', severity: 'warning' }] }], imported: 1 }, 201]
      }],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?tab=issued&einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    expect(await within(flyout).findByTestId('einvoice-transmissions')).toHaveTextContent('IT01234567897_00001.xml')
    expect(within(flyout).getByTestId('einvoice-retention')).toHaveTextContent('10 anni')
    expect(within(flyout).queryByTestId('einvoice-credit-note')).toBeNull()

    fireEvent.click(within(flyout).getByTestId('einvoice-download-xml'))
    await waitFor(() => expect(click).toHaveBeenCalled())
    expect(reads()).toContain('/einvoices/5/xml/')

    fireEvent.change(within(flyout).getByTestId('einvoice-sdi-id'), { target: { value: '4410325' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-mark-sent'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/einvoices/5/mark-sent/', body: { sdi_id: '4410325' } })
    expect(await within(flyout).findByTestId('einvoice-status')).toHaveTextContent('Inviata')

    fireEvent.click(within(flyout).getByTestId('einvoice-import-receipt'))
    const modal = await screen.findByTestId('einvoice-receipts-modal')
    const file = new File(['<xml/>'], 'IT01234567897_00001_MC_001.xml', { type: 'application/xml' })
    fireEvent.change(within(modal).getByTestId('einvoice-receipts-file'), { target: { files: [file] } })
    fireEvent.click(within(modal).getByTestId('einvoice-receipts-send'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].form).toBe(true)
    expect(writes[1].body.getAll('file').map((item) => item.name)).toEqual(['IT01234567897_00001_MC_001.xml'])
    expect(writes[1].body.get('einvoice_id')).toBe('5')
    expect(await within(modal).findByTestId('einvoice-receipt-result-0')).toHaveTextContent('Mancata consegna: TD01 A/1 del 25/11/26 ora è «Non consegnata (emessa)».')
    fireEvent.click(within(modal).getByTestId('einvoice-receipts-close'))
    expect(await within(flyout).findByTestId('einvoice-warnings')).toHaveTextContent('Consegna al cliente la copia di cortesia.')
    expect(await within(flyout).findByTestId('einvoice-receipts')).toHaveTextContent('Mancata consegna')
    expect(within(flyout).getByTestId('einvoice-courtesy-done')).toBeInTheDocument()
    // the credit note is the administrators'
    expect(within(flyout).queryByTestId('einvoice-credit-note')).toBeNull()
  })

  it('lets an administrator open the credit note TD04 as a new draft, with a reason', async () => {
    const delivered = { ...GENERATED, status: 'delivered', actions: ['download', 'pdf', 'credit_note'] }
    const note = detail({ id: 6, document_type: 'TD04', source: 'credit_note', corrects_id: 5, corrects: { id: 5, document_type: 'TD01', status: 'delivered', number_text: 'A/1', issued_on: '2026-11-25' },
      actions: ['edit', 'delete', 'checks', 'generate'] })
    const { writes } = server([
      [/^GET \/einvoices\/6\//, note],
      [/^GET \/einvoices\/5\//, delivered],
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?/, page([])],
      [/^POST \/einvoices\/5\/credit-note\//, [{ ...note, warnings: [] }, 201]],
    ])
    wrap(<EInvoicesPage user={admin} />, '/einvoices?tab=issued&einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    fireEvent.click(await within(flyout).findByTestId('einvoice-credit-note'))
    const modal = await screen.findByTestId('einvoice-credit-note-modal')
    fireEvent.change(within(modal).getByTestId('einvoice-credit-note-reason'), { target: { value: 'corto' } })
    fireEvent.click(within(modal).getByTestId('einvoice-credit-note-confirm'))
    expect(await within(modal).findByTestId('einvoice-credit-note-error')).toBeInTheDocument()
    expect(writes).toEqual([])
    fireEvent.change(within(modal).getByTestId('einvoice-credit-note-reason'), { target: { value: 'Prezzo della molitura errato' } })
    fireEvent.click(within(modal).getByTestId('einvoice-credit-note-confirm'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/einvoices/5/credit-note/', body: { reason: 'Prezzo della molitura errato' } })
    expect(writes[0].body.issued_on).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('einvoice=6'))
    expect(await screen.findByTestId('einvoice-link-corrects')).toHaveTextContent('TD01 A/1 del 25/11/26')
  })
})

describe('a new draft', { timeout: 30_000 }, () => {
  const TICKETS = [
    { id: 31, queue_number: 12, campaign: '2026/27', status: 'collected', olives_kg: '520.000', charges_closed_at: '2026-11-24T10:00:00+01:00', settlement: null },
    { id: 32, queue_number: 13, campaign: '2026/27', status: 'completed', olives_kg: '300.000', charges_closed_at: null, settlement: null },
    { id: 33, queue_number: 14, campaign: '2026/27', status: 'queued', olives_kg: '200.000', charges_closed_at: null, settlement: null },
  ]
  const routes = (extra = []) => [
    ...extra,
    [/^GET \/einvoices\/series\//, SERIES],
    [/^GET \/einvoices\/code-tables\//, TABLES],
    [/^GET \/einvoices\/\?/, page([])],
    [/^GET \/einvoices\/5\//, detail()],
    [/^GET \/customers\/7\//, { id: 7, customer_number: 'C0007' }],
    [/^GET \/queue-tickets\/\?/, { count: TICKETS.length, next: null, results: TICKETS }],
  ]

  it('bills the closed partite of a customer, and asks an administrator a reason for one already certified', async () => {
    let attempts = 0
    const { writes } = server(routes([
      [/^POST \/einvoices\/$/, () => {
        attempts += 1
        return attempts === 1
          ? [{ detail: 'La partita è già certificata.', code: 'already_certified', ticket_id: 31, certified: '104.00' }, 409]
          : [{ ...detail(), warnings: [{ code: 'courtesy_copy_required', severity: 'warning' }] }, 201]
      }],
    ]))
    wrap(<EInvoicesPage user={admin} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    const ticket = await within(flyout).findByTestId('einvoice-new-ticket-31')
    expect(within(flyout).getByLabelText('Partita 12 (2026/27) · 520 kg · addebiti chiusi')).toBe(ticket)
    expect(within(flyout).getByTestId('einvoice-new-ticket-32')).toBeDisabled() // charges open
    expect(within(flyout).queryByTestId('einvoice-new-ticket-33')).toBeNull() // not milled
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    expect(await within(flyout).findByTestId('einvoice-new-error')).toHaveTextContent('Scegli la partita da fatturare.')
    expect(writes).toEqual([])

    fireEvent.click(ticket)
    fireEvent.change(within(flyout).getByTestId('einvoice-new-type'), { target: { value: 'TD24' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ source: 'partita', document_type: 'TD24', ticket_ids: [31] })
    const firstKey = writes[0].headers['Idempotency-Key']
    expect(firstKey).toBeTruthy()
    expect(await within(flyout).findByTestId('einvoice-new-error')).toHaveTextContent('già certificata')
    fireEvent.change(within(flyout).getByTestId('einvoice-new-override'), { target: { value: 'Documento FIC importato per errore' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body).toEqual({ source: 'partita', document_type: 'TD24', ticket_ids: [31], override_reason: 'Documento FIC importato per errore' })
    expect(writes[1].headers['Idempotency-Key']).not.toBe(firstKey)
    // the draft opens with the warnings of its creation
    const draft = await screen.findByTestId('einvoice-flyout')
    expect(await within(draft).findByTestId('einvoice-warnings')).toHaveTextContent('Consegna al cliente la copia di cortesia.')
    expect(screen.getByTestId('location')).toHaveTextContent('einvoice=5')
  })

  it('tells the office that only an administrator bills a partita already certified', async () => {
    server(routes([[/^POST \/einvoices\/$/, [{ detail: 'Già certificata.', code: 'already_certified', ticket_id: 31 }, 409]]]))
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    fireEvent.click(await within(flyout).findByTestId('einvoice-new-ticket-31'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    expect(await within(flyout).findByTestId('einvoice-new-error')).toHaveTextContent('Solo un amministratore')
    expect(within(flyout).queryByTestId('einvoice-new-override')).toBeNull()
  })

  it('takes free lines, gross by default, with the nature of a zero rate', async () => {
    const { writes } = server(routes([[/^POST \/einvoices\/$/, [{ ...detail({ source: 'free' }), warnings: [] }, 201]], [/^GET \/delivery-notes\//, page([])]]))
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-source-free'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    expect(await within(flyout).findByTestId('einvoice-new-error')).toHaveTextContent('Correggi le righe evidenziate.')
    expect(within(flyout).getByText('Scrivi la descrizione.')).toBeInTheDocument()
    fireEvent.change(within(flyout).getByTestId('einvoice-line-0-description'), { target: { value: 'Lavaggio olive' } })
    fireEvent.change(within(flyout).getByTestId('einvoice-line-0-quantity'), { target: { value: '2' } })
    fireEvent.change(within(flyout).getByTestId('einvoice-line-0-unit'), { target: { value: 'q.le' } })
    fireEvent.change(within(flyout).getByTestId('einvoice-line-0-price'), { target: { value: '5,20' } })
    fireEvent.change(within(flyout).getByTestId('einvoice-line-0-rate'), { target: { value: '0' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    expect(await within(flyout).findByText('Aliquota zero: scegli la natura IVA.')).toBeInTheDocument()
    await waitFor(() => expect(within(flyout).getByTestId('einvoice-line-0-nature')).toHaveTextContent('N2.2'))
    fireEvent.change(within(flyout).getByTestId('einvoice-line-0-nature'), { target: { value: 'N2.2' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({
      source: 'free', document_type: 'TD01', customer_id: 7, prices_include_vat: true,
      lines: [{ description: 'Lavaggio olive', quantity: '2', unit: 'q.le', unit_price: '5.20', vat_rate: '0', vat_nature: 'N2.2' }],
    })
  })
})

describe('the lists that only fill a select', { timeout: 30_000 }, () => {
  // the answers without a detail: the text is the page's, with the HTTP status for support
  it('say when they cannot be read: the DDT, the VAT natures, the RT originals', async () => {
    server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/code-tables\//, [{}, 500]],
      [/^GET \/einvoices\/\?/, page([])],
      [/^GET \/delivery-notes\//, [{}, 500]],
      [/^GET \/fiscal-documents\//, [{}, 500]],
    ])
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-source-free'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    expect(await within(flyout).findByTestId('einvoice-lines-ddt-error')).toHaveTextContent('Impossibile caricare i DDT del cliente.')
    fireEvent.change(within(flyout).getByTestId('einvoice-line-0-rate'), { target: { value: '0' } })
    expect(await within(flyout).findByText(/Impossibile caricare le nature IVA\. \(HTTP 500\)/)).toBeInTheDocument()

    const { unmount } = wrap(<RtDocumentFlyout user={admin} onClose={vi.fn()} />)
    const rt = (await screen.findAllByTestId('einvoice-rt')).at(-1)
    fireEvent.click(within(rt).getByTestId('einvoice-rt-kind-return'))
    fireEvent.focus(within(rt).getByTestId('comboBoxSearchInput'))
    expect(await within(rt).findByText(/Impossibile cercare i documenti commerciali\. \(HTTP 500\)/)).toBeInTheDocument()
    unmount()
  })
})

describe('the SdI receipts from the page', { timeout: 30_000 }, () => {
  it('shows the refusal of each file when none is imported', async () => {
    const { writes } = server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?/, page([])],
      [/^POST \/einvoices\/receipts\//, [{
        detail: 'Ricevuta non gestita.', code: 'receipt_kind_not_supported', kind: 'NE',
        results: [{ ok: false, error: { detail: 'Ricevuta non gestita.', code: 'receipt_kind_not_supported', kind: 'NE' }, status: 400 }],
      }, 400]],
    ])
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-receipts-open'))
    const modal = await screen.findByTestId('einvoice-receipts-modal')
    expect(within(modal).getByTestId('einvoice-receipts-send')).toBeDisabled()
    fireEvent.change(within(modal).getByTestId('einvoice-receipts-file'), { target: { files: [new File(['<x/>'], 'esito.xml')] } })
    fireEvent.click(within(modal).getByTestId('einvoice-receipts-send'))
    const result = await within(modal).findByTestId('einvoice-receipt-result-0')
    expect(result).toHaveAttribute('data-ok', 'false')
    expect(result).toHaveTextContent('esito.xml')
    expect(result).toHaveTextContent('Ricevuta NE non gestita')
    expect(writes[0].body.get('einvoice_id')).toBeNull()
  })
})

describe('the commercial document of the RT', { timeout: 30_000 }, () => {
  it('records a sale with its payments split, and the void only for the administrators', async () => {
    const { writes } = server([
      [/^POST \/rt-documents\//, [{ id: 90, kind: 'commercial', number: '0012-0034', rt_document_kind: 'sale', warnings: [] }, 201]],
    ])
    const onClose = vi.fn()
    const { unmount } = wrap(<RtDocumentFlyout user={office} onClose={onClose} />)
    const flyout = await screen.findByTestId('einvoice-rt')
    expect(within(flyout).queryByTestId('einvoice-rt-kind')).toBeNull() // a sale only for the office
    fireEvent.change(within(flyout).getByTestId('einvoice-rt-serial'), { target: { value: '99mex012345' } })
    fireEvent.change(within(flyout).getByTestId('einvoice-rt-number'), { target: { value: '12-34' } })
    fireEvent.change(within(flyout).getByTestId('einvoice-rt-cash'), { target: { value: '30' } })
    fireEvent.change(within(flyout).getByTestId('einvoice-rt-electronic'), { target: { value: '20,00' } })
    expect(within(flyout).getByTestId('einvoice-rt-total')).toHaveTextContent('50,00')
    fireEvent.click(within(flyout).getByTestId('einvoice-rt-save'))
    expect(await within(flyout).findByTestId('einvoice-rt-error')).toHaveTextContent('zzzz-nnnn')
    fireEvent.change(within(flyout).getByTestId('einvoice-rt-number'), { target: { value: '0012-0034' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-rt-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({
      rt_document_kind: 'sale', rt_serial: '99MEX012345', number: '0012-0034', amount_cash: '30', amount_electronic: '20.00', amount_not_collected: '0.00',
    })
    expect(writes[0].headers['Idempotency-Key']).toBeTruthy()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(toasts.map((toast) => toast.title)).toContain('Documento commerciale 0012-0034 registrato.')
    unmount()

    server([])
    wrap(<RtDocumentFlyout user={admin} onClose={vi.fn()} />)
    const second = await screen.findByTestId('einvoice-rt')
    fireEvent.click(within(second).getByTestId('einvoice-rt-kind-void'))
    expect(within(second).getByTestId('einvoice-rt-original')).toBeInTheDocument()
    fireEvent.change(within(second).getByTestId('einvoice-rt-serial'), { target: { value: 'RT1' } })
    fireEvent.change(within(second).getByTestId('einvoice-rt-number'), { target: { value: '0012-0035' } })
    fireEvent.change(within(second).getByTestId('einvoice-rt-cash'), { target: { value: '50' } })
    fireEvent.click(within(second).getByTestId('einvoice-rt-save'))
    expect(await within(second).findByTestId('einvoice-rt-error')).toHaveTextContent('Annullo e reso indicano il documento originale.')
  })
})

describe('the customer\'s FatturaPA data', { timeout: 30_000 }, () => {
  const CUSTOMER = { id: 7, version: 3, customer_number: 'C0007', sdi_recipient_code: '', pec: '', fiscal_regime_code: '' }
  const CHECK = {
    customer_id: 7, customer_number: 'C0007', buyer: { missing: ['postal_code'], warnings: [{ code: 'tax_code_checksum', severity: 'warning', field: 'tax_code' }] },
    seller: null, channel: { recipient_code: '0000000', pec: '', courtesy_copy: true }, public_administration: false, foreign: false, einvoice_checked_at: null,
  }

  it('is a tab of the office only', () => {
    expect(customerEInvoiceTab({ user: office, customer: CUSTOMER })).toEqual({ id: 'einvoice', labelKey: 'einvoicing.customer.tab', 'data-test-subj': 'einvoice-customer-tab' })
    expect(customerEInvoiceTab({ user: tablet, customer: CUSTOMER })).toBeNull()
    expect(customerEInvoiceTab({ user: office, customer: { id: 'tmp-1', provisional: true } })).toBeNull()
  })

  it('names what is missing, saves the channel with If-Match and records the check', async () => {
    let check = CHECK
    const onChanged = vi.fn()
    const { writes } = server([
      [/^GET \/einvoices\/code-tables\//, TABLES],
      [/^GET \/customers\/7\//, CUSTOMER],
      [/^GET \/einvoices\/customers\/7\/check\//, () => check],
      [/^PATCH \/customers\/7\//, ({ init }) => ({ ...CUSTOMER, ...JSON.parse(init.body), version: 4 })],
      [/^POST \/einvoices\/customers\/7\/check\//, () => {
        check = { ...check, einvoice_checked_at: '2026-11-25T12:00:00+01:00' }
        return check
      }],
    ])
    wrap(<CustomerEInvoicePanel customer={{ id: 7 }} user={office} onChanged={onChanged} />)
    expect(await screen.findByTestId('einvoice-customer-missing')).toHaveTextContent('Mancano: CAP.')
    expect(screen.getByTestId('einvoice-customer-channel')).toHaveTextContent('Codice destinatario 0000000')
    expect(screen.getByTestId('einvoice-customer-channel')).toHaveTextContent('Copia di cortesia')
    expect(screen.getByTestId('einvoice-customer-warnings')).toHaveTextContent('Il codice fiscale non torna')
    expect(screen.getByTestId('einvoice-customer-checked-at')).toHaveTextContent('Mai')

    fireEvent.change(screen.getByTestId('einvoice-customer-sdi_recipient_code'), { target: { value: 'm5uxcr' } })
    expect(screen.getByTestId('einvoice-customer-save')).toBeDisabled()
    expect(screen.getByText('Il codice destinatario ha 7 caratteri, lettere maiuscole e cifre.')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('einvoice-customer-sdi_recipient_code'), { target: { value: 'm5uxcr1' } })
    fireEvent.click(screen.getByTestId('einvoice-customer-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'PATCH', path: '/customers/7/', body: { sdi_recipient_code: 'M5UXCR1' } })
    expect(writes[0].headers['If-Match']).toBe('"3"')
    expect(writes[0].headers['Idempotency-Key']).toBeTruthy()
    await waitFor(() => expect(onChanged).toHaveBeenCalled())

    fireEvent.click(screen.getByTestId('einvoice-customer-checked'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1]).toMatchObject({ method: 'POST', path: '/einvoices/customers/7/check/' })
    await waitFor(() => expect(screen.getByTestId('einvoice-customer-checked-at')).not.toHaveTextContent('Mai'))
  })

  it('never overwrites a change made elsewhere: a 412 asks to reload', async () => {
    server([
      [/^GET \/einvoices\/code-tables\//, TABLES],
      [/^GET \/customers\/7\//, CUSTOMER],
      [/^GET \/einvoices\/customers\/7\/check\//, CHECK],
      [/^PATCH \/customers\/7\//, [{ detail: 'Versione cambiata.', code: 'version_mismatch', current_version: 5 }, 412]],
    ])
    wrap(<CustomerEInvoicePanel customer={{ id: 7 }} user={office} />)
    fireEvent.change(await screen.findByTestId('einvoice-customer-pec'), { target: { value: 'cliente@pec.example.it' } })
    fireEvent.click(screen.getByTestId('einvoice-customer-save'))
    expect(await screen.findByTestId('einvoice-customer-stale')).toBeInTheDocument()
  })
})

describe('the mill\'s FatturaPA data and the e-invoicing policy', { timeout: 30_000 }, () => {
  it('saves only the mill fields that changed, checked as the server does', async () => {
    const SETTINGS = {
      legal_name: 'Frantoio', vat_number: '01234567897', fiscal_regime_code: '', seat_address: '', seat_street_number: '', seat_postal_code: '', seat_city: '',
      seat_province: '', seat_country_code: 'IT', rea_office: '', rea_number: '', share_capital: null, sole_shareholder: '', liquidation_status: '', iban: '',
      sdi_recipient_code: '', pec: '',
    }
    const { writes } = server([
      [/^GET \/einvoices\/code-tables\//, TABLES],
      [/^GET \/app-settings\//, SETTINGS],
      [/^PATCH \/app-settings\//, ({ init }) => ({ ...SETTINGS, ...JSON.parse(init.body) })],
    ])
    wrap(<MillEInvoiceDataPanel user={admin} />)
    expect(await screen.findByTestId('settings-einvoice-missing')).toHaveTextContent('Regime fiscale, Indirizzo, CAP, Comune, Provincia')
    await waitFor(() => expect(screen.getByTestId('settings-einvoice-fiscal_regime_code')).toHaveTextContent('RF01 · Ordinario'))
    fireEvent.change(screen.getByTestId('settings-einvoice-fiscal_regime_code'), { target: { value: 'RF01' } })
    fireEvent.change(screen.getByTestId('settings-einvoice-seat_postal_code'), { target: { value: '7010' } })
    expect(screen.getByTestId('settings-einvoice-save')).toBeDisabled()
    fireEvent.change(screen.getByTestId('settings-einvoice-seat_postal_code'), { target: { value: '70100' } })
    fireEvent.change(screen.getByTestId('settings-einvoice-seat_province'), { target: { value: 'ba' } })
    fireEvent.click(screen.getByTestId('settings-einvoice-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ fiscal_regime_code: 'RF01', seat_postal_code: '70100', seat_province: 'BA' })
    expect(await screen.findByTestId('settings-einvoice-saved')).toBeInTheDocument()
  })

  it('is not shown to the office', () => {
    const { fetchMock } = server([])
    const { container } = render(<EuiProvider colorMode="light"><MillEInvoiceDataPanel user={office} /></EuiProvider>)
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('edits the policy section and shows the server\'s refusal of an adapter that does not exist', async () => {
    const POLICY = { einvoice_adapter: 'manual_xml_v1', rt_adapter: 'manual', einvoice_retention_years: 10, bollo_charged_to_customer: false, updated_at: null, updated_by_username: null }
    let attempts = 0
    const onSaved = vi.fn()
    const { writes } = server([
      [/^GET \/admin-policy\/einvoicing\//, POLICY],
      [/^PATCH \/admin-policy\/einvoicing\//, ({ init }) => {
        attempts += 1
        return attempts === 1
          ? [{ detail: 'Regole non valide.', code: 'invalid_policy', errors: { einvoice_adapter: 'Adattatore non disponibile: manual_xml_v1.' } }, 400]
          : { ...POLICY, ...JSON.parse(init.body) }
      }],
    ])
    wrap(<EInvoicingPolicyPanel user={admin} onSaved={onSaved} />)
    fireEvent.change(await screen.findByTestId('policy-einvoicing-adapter'), { target: { value: 'provider_x' } })
    fireEvent.click(screen.getByTestId('policy-einvoicing-save'))
    expect(await screen.findByText('Adattatore non disponibile: manual_xml_v1.')).toBeInTheDocument()
    expect(onSaved).not.toHaveBeenCalled()
    fireEvent.change(screen.getByTestId('policy-einvoicing-adapter'), { target: { value: 'manual_xml_v1' } })
    fireEvent.click(screen.getByTestId('policy-einvoicing-bollo'))
    fireEvent.click(screen.getByTestId('policy-einvoicing-save'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body).toEqual({ bollo_charged_to_customer: true })
    await waitFor(() => expect(onSaved).toHaveBeenCalled())

    server([[/^GET \/admin-policy\/einvoicing\//, POLICY]])
    wrap(<EInvoicingPolicyPanel user={office} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-einvoicing-read-only')).toBeInTheDocument()
  })
})
