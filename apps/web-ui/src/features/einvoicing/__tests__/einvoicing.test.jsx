import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// the pickers search the customers on the server: a button that picks C0007 is enough here
vi.mock('../../../ui/CustomerPicker', () => ({
  default: ({ onChange, error, disabled, description, 'data-test-subj': subj }) => (
    <>
      <button type="button" data-test-subj={subj} disabled={disabled} aria-describedby={description ? `${subj}-description` : undefined} onClick={() => onChange(7)}>pick</button>
      {description && <span id={`${subj}-description`}>{description}</span>}
      {error && <span>{error}</span>}
    </>
  ),
}))

import EInvoicesPage from '../../../pages/EInvoicesPage'
import UiProvider from '../../../ui/UiProvider'
import i18n from '../../../i18n'
import { ROUTES } from '../../../routes'
import CustomerEInvoicePanel, { customerEInvoiceTab } from '../CustomerEInvoicePanel'
import EInvoicingPolicyPanel from '../EInvoicingPolicyPanel'
import MillEInvoiceDataPanel from '../MillEInvoiceDataPanel'
import RtDocumentFlyout from '../RtDocumentFlyout'
import { linesFromDraft, validateLines } from '../FreeLinesEditor'
import {
  codeText, decimalText, divideDecimal, errorDetails, invoicedCharges, isPositiveDecimal, itemText, parsePrice, parseQuantity, parseRate,
} from '../einvoicingApi'
import { notifications } from '@mantine/notifications'
import { ApiError } from '../../../lib/api'

// The e-invoices page with its tabs and lists, the draft's drawer (checks, header, lines,
// generation), a generated invoice (XML, sent by hand, receipts), the administrators' credit
// note, the new drafts of every source, the SdI receipts' upload, the RT document, the customer's
// and the mill's FatturaPA data, the e-invoicing policy, the texts of the refusals and warnings.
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
  <UiProvider env="test">
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="*" element={<>{node}<Location /></>} /></Routes>
    </MemoryRouter>
  </UiProvider>,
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
// `default_for`: the types a new draft takes the series for, by the server's rule
const SERIES = [
  { code: 'A', description: 'Fatture', self_invoice: false, document_types: ['TD01', 'TD02', 'TD04', 'TD24'], is_active: true, default_for: ['TD01'] },
  { code: 'AF', description: 'Autofatture', self_invoice: true, document_types: ['TD01'], is_active: true, default_for: ['TD01'] },
  // the deferred invoices' own series
  { code: 'D', description: 'Fatture differite (TD24)', self_invoice: false, document_types: ['TD24'], is_active: true, default_for: ['TD24'] },
]
// the members' series, listed to who settles the members: it numbers their invoices only (400 member_series_reserved)
const MEMBER_SERIES = [...SERIES, { code: 'AS', description: 'Fatture per conto dei soci', self_invoice: true, document_types: ['TD01'],
  is_active: true, default_for: [], member_settlement: true }]
const seriesValues = (select) => [...select.querySelectorAll('option')].map((option) => option.value)
const TABLES = {
  date: '2026-11-25', schema_version: '1.2.3', spec_version: '1.9.1',
  fiscal_regimes: [{ code: 'RF01', description: 'Ordinario', verified: true }, { code: 'RF04', description: 'Agricoltura', verified: true }],
  vat_natures: [{ code: 'N1', description: 'Escluse ex art. 15', stamp_duty: true, verified: false }, { code: 'N2.2', description: 'Non soggette', stamp_duty: true, verified: false }],
  legal_references: [], payment_methods: [],
}

beforeEach(() => {
  i18n.changeLanguage('it')
  // the toasts of the earlier tests: Mantine keeps them in one store
  notifications.clean()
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

  it('translate the refusals and the warnings with their data, never the server detail', () => {
    expect(codeText('customer_data_incomplete', { fields: ['postal_code', 'province'] })).toBe('Dati del cliente incompleti: mancano CAP, Provincia.')
    expect(codeText('invoice_late', { days: 13, term_days: 12, effettuazione: '2026-11-10' })).toBe('Fattura in ritardo: 13 giorni dall\'effettuazione del 10/11/26, il termine è 12.')
    expect(codeText('deferred_late', { deadline: '2026-12-15' })).toBe('Fattura differita in ritardo: il termine era il 15/12/26.')
    expect(codeText('einvoice_rejected', { error_codes: ['00305', '00311'] })).toContain('00305, 00311')
    expect(codeText('document_not_linkable')).toContain('non certifica')
    // a series or a replacement the server refuses for a draft
    expect(codeText('member_series_reserved', { field: 'series' })).toBe("La serie dei soci numera solo le fatture per conto dei soci: scegli un'altra serie.")
    expect(codeText('replaces_kind_mismatch', { field: 'replaces_id' })).toBe('Una fattura si sostituisce con un documento dello stesso tipo, mai con una nota di credito.')
    // the counter's own action, in words
    expect(codeText('use_source_action', { action: 'retail_return', retail_sale_id: 21 }))
      .toBe('Il documento è della vendita al banco n. 21: registra il reso dal Banco, che registra anche il documento di reso.')
    expect(codeText('use_source_action', { action: 'other' })).toBe('Il documento è di una vendita al banco: annullo e reso si registrano dal Banco.')
    expect(itemText({ code: 'unknown_code', detail: 'Testo del server' })).toBe('Testo del server')
    const schema = new ApiError('x', 400, { code: 'schema_invalid', errors: [{ code: 'xsd', path: 'FatturaElettronicaBody/DatiGenerali', message: 'Manca Numero.' }] })
    expect(errorDetails(schema)).toEqual(['FatturaElettronicaBody/DatiGenerali: Manca Numero.'])
    i18n.changeLanguage('en')
    expect(codeText('mill_fiscal_data_missing', { fields: ['fiscal_regime_code', 'seat_postal_code'] })).toBe('The mill\'s fiscal data miss in the settings: Tax regime, Seat postal code.')
  })

  it('translate the codes with the data they name', () => {
    // invoice_late names its effettuazione, and the partita by its queue number among the lines
    const late = { code: 'invoice_late', severity: 'warning', days: 14, term_days: 12, effettuazione: '2026-11-10', ticket_id: 31 }
    expect(itemText(late, { lines: [LINE] })).toBe('Fattura in ritardo: 14 giorni dall\'effettuazione della partita 12 del 10/11/26, il termine è 12.')
    expect(itemText(late)).toBe('Fattura in ritardo: 14 giorni dall\'effettuazione del 10/11/26, il termine è 12.')
    expect(codeText('resend_after_5_days', { days: 7, notified_on: '2026-11-18' })).toBe('Reinvio dopo 7 giorni dallo scarto notificato il 18/11/26: oltre 5 giorni verifica con il commercialista.')
    expect(codeText('deferred_requires_ddt', { line_number: 2 })).toContain('la riga 2 non ce l\'ha')
    // the compensation rates are set by the mill's administrators, among the legal thresholds
    expect(codeText('compensation_rate_missing', { threshold: 'AGRI_COMPENSATION_OLIVE_OIL' }))
      .toBe('Percentuale di compensazione da impostare: la inserisce un amministratore in Regole amministrative, scheda Conformità (Soglie di legge).')
    // receipt_invalid: a text per reason, the generic one without
    expect(codeText('receipt_invalid', { reason: 'doctype' })).toContain('DOCTYPE')
    expect(codeText('receipt_invalid', { reason: 'encoding' })).toContain('UTF-8')
    expect(codeText('receipt_invalid', { reason: 'syntax' })).toBe('Il file non è un XML leggibile: non è una ricevuta dello SdI.')
    expect(codeText('receipt_invalid', {})).toBe('Il file non è una ricevuta dello SdI leggibile.')
    expect(codeText('receipt_invalid', { reason: 'unknown' })).toBe('Il file non è una ricevuta dello SdI leggibile.')
    expect(codeText('receipt_hash_missing', { einvoice_id: 5, kind: 'RC' })).toBe('Ricevuta di consegna senza l\'impronta (Hash) del file inviato: non si abbina a una fattura. Scarica di nuovo la ricevuta dal portale.')
    expect(codeText('receipt_hash_signed_file', { file_name: 'IT01234567897_00001.xml.p7m' })).toContain('IT01234567897_00001.xml.p7m')
    expect(codeText('charges_invoiced', { einvoice_id: 9, einvoice_status: 'draft' })).toContain('in una fattura elettronica (Bozza)')
    expect(codeText('date_before_original', { field: 'issued_on', original_date: '2026-11-20' })).toBe('Annullo e reso non possono precedere il documento originale del 20/11/26.')
    expect(codeText('rt_customer_mismatch', { field: 'customer_id', rt_original_id: 4 })).toContain('di un altro cliente')
    // the checks name the last invoice of the series a draft's date precedes
    expect(codeText('date_before_previous', { field: 'issued_on', previous_number: 'A/3', previous_date: '2026-11-20' }))
      .toBe('La data precede quella dell\'ultima fattura della serie (A/3 del 20/11/26): scegli una data da quel giorno in poi, o un\'altra serie.')
    // the fiscal document's own codes come from credits.errors
    expect(codeText('einvoice_links_immutable', { document_id: 40 })).toContain('nota di credito e una nuova fattura')
    expect(codeText('file_content_mismatch')).toBe('Il contenuto del file non corrisponde alla sua estensione.')
    // the refusal that names the invoice billing the charges
    expect(invoicedCharges(new ApiError('x', 409, { code: 'charges_invoiced', einvoice_id: 9, einvoice_status: 'sent' }))).toEqual({ einvoiceId: 9, status: 'sent' })
    expect(invoicedCharges(new ApiError('x', 409, { code: 'has_delivery' }))).toBeNull()
    expect([isPositiveDecimal('0.00'), isPositiveDecimal(null), isPositiveDecimal('0.01'), isPositiveDecimal('104.00')]).toEqual([false, false, true, true])
    i18n.changeLanguage('en')
    expect(codeText('charges_invoiced', { einvoice_status: 'delivered' })).toContain('on an e-invoice (Delivered)')
  })

  it('translate the numbering and replacement refusals, and point a foreign customer to the fiscal documents', () => {
    expect(codeText('progressive_not_increasing', { last_progressive: '00009' })).toBe('Il progressivo di invio non torna indietro: indicane uno dopo 00009.')
    expect(codeText('already_replaced')).toBe("La fattura scartata è già sostituita da un'altra.")
    expect(codeText('foreign_customer_not_supported')).toContain('documento esterno in Documenti fiscali')
    for (const code of ['invalid_year', 'invalid_number', 'start_date_outside_year', 'invalid_progressive', 'replaces_customer_mismatch', 'series_in_use',
      'replaces_not_discarded']) {
      expect(codeText(code), code).toBeTruthy()
    }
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

describe('EInvoicesPage', () => {
  it('is the route of the staff, with its tabs, the manual notice and the drafts first', async () => {
    const route = ROUTES.find((item) => item.id === 'einvoices')
    expect((await route.Component.load()).default).toBe(EInvoicesPage)
    const { reads } = server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
    ])
    wrap(<EInvoicesPage user={office} />)
    expect(within(screen.getByTestId('einvoice-page')).getByRole('heading', { name: 'Fatture elettroniche', level: 1 })).toBeInTheDocument()
    expect(['drafts', 'issued', 'rejected', 'all'].map((id) => screen.getByTestId(`einvoice-tab-${id}`).textContent))
      .toEqual(['Bozze', 'Emesse e inviate', 'Esiti e scarti', 'Tutte'])
    expect(screen.getByTestId('einvoice-manual-notice')).toHaveTextContent('Invio manuale allo SdI')
    const row = await screen.findByTestId('einvoice-row-5')
    expect(row).toHaveTextContent('Bozza n. 5')
    expect(row).toHaveTextContent('C0007 · Oleificio Cliente S.r.l.')
    expect(within(row).getByTestId('einvoice-row-total')).toHaveTextContent('104,00')
    expect(within(row).getByTestId('einvoice-row-status')).toHaveTextContent('Bozza')
    expect(reads()).toContain('/einvoices/?status=draft&page=1&page_size=25')

    fireEvent.click(screen.getByTestId('einvoice-tab-issued'))
    await waitFor(() => expect(reads()).toContain('/einvoices/?status=generated%2Csent%2Cdelivered%2Cissued_not_delivered&page=1&page_size=25'))
    expect(screen.getByTestId('location')).toHaveTextContent('/einvoices?tab=issued')
    fireEvent.click(screen.getByTestId('einvoice-filter-courtesy'))
    await waitFor(() => expect(reads().some((path) => path.includes('courtesy_copy=pending'))).toBe(true))
    expect(screen.getByTestId('einvoice-new-open')).toBeInTheDocument()
    expect(screen.getByTestId('einvoice-receipts-open')).toBeInTheDocument()
    expect(screen.getByTestId('einvoice-rt-open')).toBeInTheDocument()
  })

  it('searches by the number as printed or the customer, from the first page, once the typing pauses', async () => {
    const { reads } = server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?.*q=/, page([])],
      [/^GET \/einvoices\/\?/, { count: 30, page: 1, page_size: 25, results: [BRIEF] }],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?tab=all')
    await screen.findByTestId('einvoice-row-5')
    fireEvent.click(within(screen.getByTestId('einvoice-table')).getByTestId('einvoice-pagination-next'))
    await waitFor(() => expect(reads()).toContain('/einvoices/?page=2&page_size=25'))
    fireEvent.change(screen.getByTestId('einvoice-filter-search'), { target: { value: 'A/' } })
    fireEvent.change(screen.getByTestId('einvoice-filter-search'), { target: { value: ' A/12 ' } })
    await waitFor(() => expect(reads()).toContain('/einvoices/?q=A%2F12&page=1&page_size=25'))
    // one request for the whole word, never one per keystroke
    expect(reads().filter((path) => path.includes('q='))).toEqual(['/einvoices/?q=A%2F12&page=1&page_size=25'])
    expect(await screen.findByText('Nessuna fattura trovata per «A/12».')).toBeInTheDocument()
    // a new tab clears the search
    fireEvent.click(screen.getByTestId('einvoice-tab-drafts'))
    await waitFor(() => expect(screen.getByTestId('einvoice-filter-search')).toHaveValue(''))
  })

  it('clears the search from the button in its field', async () => {
    server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?tab=all')
    await screen.findByTestId('einvoice-row-5')
    expect(screen.queryByTestId('einvoice-filter-search-clear')).toBeNull()
    fireEvent.change(screen.getByTestId('einvoice-filter-search'), { target: { value: 'A/12' } })
    const clear = screen.getByTestId('einvoice-filter-search-clear')
    expect(clear.tagName).toBe('BUTTON')
    fireEvent.click(clear)
    expect(screen.getByTestId('einvoice-filter-search')).toHaveValue('')
    expect(screen.queryByTestId('einvoice-filter-search-clear')).toBeNull()
  })

  it('marks the rows a certified credit note reversed', async () => {
    const issued = { ...BRIEF, status: 'delivered', number: 1, number_text: 'A/1', issued_on: '2026-11-20', credited: false }
    server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?/, page([{ ...issued, id: 5, credited: true }, { ...issued, id: 6, number_text: 'A/2' }])],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?tab=issued')
    const reversed = await screen.findByTestId('einvoice-row-5')
    expect(within(reversed).getByTestId('einvoice-credited')).toHaveTextContent('Stornata da nota di credito')
    expect(within(reversed).getByTestId('einvoice-credited')).toHaveAttribute('title', expect.stringContaining('si possono fatturare di nuovo'))
    expect(within(reversed).getByTestId('einvoice-row-status')).toHaveTextContent('Consegnata')
    expect(within(screen.getByTestId('einvoice-row-6')).queryByTestId('einvoice-credited')).toBeNull()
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

  it('reads the list again from the retry of a failed read', async () => {
    let down = true
    server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?/, () => (down ? [{ detail: 'Errore interno' }, 500] : page([BRIEF]))],
    ])
    wrap(<EInvoicesPage user={office} />)
    const retry = await screen.findByTestId('einvoice-list-retry')
    expect(retry).toHaveTextContent('Riprova')
    down = false
    fireEvent.click(retry)
    expect(await screen.findByTestId('einvoice-row-5')).toBeInTheDocument()
    expect(screen.queryByTestId('einvoice-list-error')).toBeNull()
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
    expect(await screen.findByText('Archivio IT01234567897_00002.zip scaricato con 1 fattura.')).toBeInTheDocument()
  })
})

describe('the draft flyout', () => {
  it('reads the draft again from the retry of a failed read', async () => {
    let down = true
    server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/5\/checks\//, { errors: [], warnings: [], schema_version: '1.2.3' }],
      [/^GET \/einvoices\/5\//, () => (down ? [{ detail: 'Errore interno' }, 500] : detail())],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    expect(await within(flyout).findByTestId('einvoice-load-error')).toBeInTheDocument()
    const retry = within(flyout).getByTestId('einvoice-retry')
    expect(retry).toHaveTextContent('Riprova')
    down = false
    fireEvent.click(retry)
    expect(await within(flyout).findByTestId('einvoice-line-row-1')).toHaveTextContent('520 kg')
    expect(within(flyout).queryByTestId('einvoice-load-error')).toBeNull()
  })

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
    expect(screen.queryByTestId('toast')).toBeNull()
    expect(within(flyout).getByTestId('einvoice-status')).toHaveTextContent('Generata')
    expect(within(flyout).getByTestId('einvoice-warnings')).toHaveTextContent('Fattura in ritardo: 13 giorni')
    expect(within(flyout).getByTestId('einvoice-file-name')).toHaveTextContent('IT01234567897_00001.xml')
    expect(within(flyout).queryByTestId('einvoice-save')).toBeNull()
    // the outcome stays until closed
    const close = within(flyout).getByTestId('einvoice-action-done-close')
    expect(close).toHaveAccessibleName('Chiudi')
    fireEvent.click(close)
    expect(within(flyout).queryByTestId('einvoice-action-done')).toBeNull()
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

  it('keeps the date of the effettuazione the server gave, and leaves the new type\'s series and date to it', async () => {
    let current = detail({ issued_on: '2026-11-20' })
    const { writes } = server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/5\//, () => current],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
      [/^PATCH \/einvoices\/5\//, () => {
        // the server picks the TD24's series D and its last operation's date
        current = detail({ document_type: 'TD24', series: 'D', issued_on: '2026-10-31' })
        return { ...current, warnings: [] }
      }],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    // a TD01 of partite comes with its date: shown as the default, never cleared
    expect(await within(flyout).findByTestId('einvoice-form-date')).toHaveValue('2026-11-20')
    expect(flyout).toHaveTextContent('Predefinita: il giorno dell\'effettuazione')
    expect(within(flyout).getByTestId('einvoice-facts')).toHaveTextContent('20/11/26')
    expect(within(flyout).getByTestId('einvoice-save')).toBeDisabled()

    fireEvent.change(within(flyout).getByTestId('einvoice-form-type'), { target: { value: 'TD24' } })
    expect(within(flyout).getByTestId('einvoice-form-series')).toHaveValue('')
    // the new type's default as the server names it (`default_for`)
    expect(within(flyout).getByTestId('einvoice-form-series')).toHaveTextContent('Predefinita del tipo (D), scelta al salvataggio')
    // the date is shown as it is: the server moves it only while it is the previous type's default
    expect(within(flyout).getByTestId('einvoice-form-date')).toHaveValue('2026-11-20')
    expect(flyout).toHaveTextContent('Se non ne scrivi una, al salvataggio prende la data del nuovo tipo.')
    // back to TD01: the draft's own series and date again
    fireEvent.change(within(flyout).getByTestId('einvoice-form-type'), { target: { value: 'TD01' } })
    expect(within(flyout).getByTestId('einvoice-form-series')).toHaveValue('A')
    expect(within(flyout).getByTestId('einvoice-form-date')).toHaveValue('2026-11-20')
    expect(within(flyout).getByTestId('einvoice-save')).toBeDisabled()

    fireEvent.change(within(flyout).getByTestId('einvoice-form-type'), { target: { value: 'TD24' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ document_type: 'TD24' }) // never series nor issued_on: the server's defaults
    // the form is filled again from the answer
    await waitFor(() => expect(within(flyout).getByTestId('einvoice-form-series')).toHaveValue('D'))
    expect(within(flyout).getByTestId('einvoice-form-date')).toHaveValue('2026-10-31')
    expect(within(flyout).getByTestId('einvoice-save')).toBeDisabled()
  })

  it('sends the series and the date the office chose with a new type', async () => {
    const { writes } = server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/5\//, detail({ issued_on: '2026-11-20' })],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
      [/^PATCH \/einvoices\/5\//, () => ({ ...detail({ document_type: 'TD24', series: 'A', issued_on: '2026-10-30' }), warnings: [] })],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    fireEvent.change(await within(flyout).findByTestId('einvoice-form-type'), { target: { value: 'TD24' } })
    await waitFor(() => expect(within(flyout).getByTestId('einvoice-form-series')).toHaveTextContent('D · Fatture differite (TD24)'))
    fireEvent.change(within(flyout).getByTestId('einvoice-form-series'), { target: { value: 'A' } })
    fireEvent.change(within(flyout).getByTestId('einvoice-form-date'), { target: { value: '2026-10-30' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    // chosen by the office: sent, even A, the draft's own series (else the server would take D)
    expect(writes[0].body).toEqual({ document_type: 'TD24', series: 'A', issued_on: '2026-10-30' })
  })

  // the series B and C the office chose (no type's default), B numbering the TD24 too
  const OWN_SERIES = [
    ...SERIES,
    { code: 'B', description: 'Seconda serie', self_invoice: false, document_types: ['TD01', 'TD24'], is_active: true, default_for: [] },
    { code: 'C', description: 'Solo immediate', self_invoice: false, document_types: ['TD01'], is_active: true, default_for: [] },
  ]

  it('never offers the members\' series to another self-invoice, and only that to a member\'s draft', async () => {
    server([
      [/^GET \/einvoices\/series\//, MEMBER_SERIES],
      [/^GET \/einvoices\/5\//, detail({ source: 'self_invoice', self_invoice: true, series: 'AF' })],
      [/^GET \/einvoices\/6\//, detail({ id: 6, source: 'member_settlement', self_invoice: true, series: 'AS' })],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
    ])
    const { unmount } = wrap(<EInvoicesPage user={admin} />, '/einvoices?einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    await waitFor(() => expect(seriesValues(within(flyout).getByTestId('einvoice-form-series'))).toEqual(['AF']))
    unmount()
    wrap(<EInvoicesPage user={admin} />, '/einvoices?einvoice=6')
    const member = await screen.findByTestId('einvoice-flyout')
    await waitFor(() => expect(seriesValues(within(member).getByTestId('einvoice-form-series'))).toEqual(['AS']))
  })

  it('keeps the customer of a free draft that replaces a discarded invoice', async () => {
    server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/5\//, detail({ source: 'free', replaces: { id: 20, document_type: 'TD01', status: 'discarded', number_text: 'A/1', issued_on: '2026-11-20' } })],
      [/^GET \/einvoices\/code-tables\//, TABLES],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?einvoice=5')
    const customer = await within(await screen.findByTestId('einvoice-flyout')).findByTestId('einvoice-form-customer')
    expect(customer).toBeDisabled()
    expect(customer).toHaveAccessibleDescription('Sostituisce la fattura A/1 del 20/11/26: il cliente resta il suo.')
  })

  it('keeps a series the office chose across a new type, and sends it', async () => {
    const { writes } = server([
      [/^GET \/einvoices\/series\//, OWN_SERIES],
      [/^GET \/einvoices\/5\//, detail({ series: 'B', issued_on: '2026-11-20' })],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
      [/^PATCH \/einvoices\/5\//, () => ({ ...detail({ document_type: 'TD24', series: 'B', issued_on: '2026-11-20' }), warnings: [] })],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('einvoice-form-series')).toHaveTextContent('B · Seconda serie'))
    fireEvent.change(within(flyout).getByTestId('einvoice-form-type'), { target: { value: 'TD24' } })
    // B numbers the TD24 too and is not the TD01's default: it stays (the server would keep it too)
    expect(within(flyout).getByTestId('einvoice-form-series')).toHaveValue('B')
    expect(within(flyout).getByTestId('einvoice-form-date')).toHaveValue('2026-11-20')
    fireEvent.click(within(flyout).getByTestId('einvoice-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ document_type: 'TD24', series: 'B' })
  })

  it('leaves to the server a series the new type is not in', async () => {
    server([
      [/^GET \/einvoices\/series\//, OWN_SERIES],
      [/^GET \/einvoices\/5\//, detail({ series: 'C', issued_on: '2026-11-20' })],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('einvoice-form-series')).toHaveTextContent('C · Solo immediate'))
    fireEvent.change(within(flyout).getByTestId('einvoice-form-type'), { target: { value: 'TD24' } })
    // C numbers only the TD01: with a TD24 the server takes the type's default (D)
    expect(within(flyout).getByTestId('einvoice-form-series')).toHaveValue('')
    expect(within(flyout).getByTestId('einvoice-form-series')).toHaveTextContent('Predefinita del tipo (D), scelta al salvataggio')
  })

  it('says why a draft is dated after its effettuazione', async () => {
    const after = { code: 'date_after_effettuazione', severity: 'info', effettuazione: '2026-12-03', previous_number: 'A/1', previous_date: '2026-12-10' }
    server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/5\//, detail({ issued_on: '2026-12-10', checks: { errors: [], warnings: [after], schema_version: '1.2.3' } })],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    expect(await within(flyout).findByTestId('einvoice-check-date_after_effettuazione')).toHaveTextContent(
      'Datata come l\'ultima fattura della serie (A/1 del 10/12/26), dopo l\'effettuazione del 03/12/26: il file indica la data di effettuazione nella causale')
  })

  it('says the generation moved a default date and names an earlier draft of the series', async () => {
    const warnings = [
      { code: 'date_updated_at_generation', severity: 'info', from: '2026-11-10', to: '2026-11-14' },
      { code: 'earlier_draft_pending', severity: 'warning', einvoice_id: 4, issued_on: '2026-11-12' },
    ]
    let current = detail({ issued_on: '2026-11-10' })
    const { writes } = server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/5\//, () => current],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
      [/^POST \/einvoices\/5\/generate\//, () => {
        current = { ...GENERATED, issued_on: '2026-11-14', warnings }
        return current
      }],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('einvoice-generate')).not.toBeDisabled())
    fireEvent.click(within(flyout).getByTestId('einvoice-generate'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(await within(flyout).findByTestId('einvoice-warning-date_updated_at_generation')).toHaveTextContent(
      'Alla generazione la data predefinita passa dal 10/11/26 al 14/11/26.')
    expect(within(flyout).getByTestId('einvoice-warning-earlier_draft_pending')).toHaveTextContent(
      'La bozza n. 4 della stessa serie ha una data precedente (12/11/26): generala prima')
  })

  it('marks the lines of goods a deferred invoice bills without their DDT, and names the late partita', async () => {
    const goods = { ...LINE, id: 12, line_number: 2, kind: 'free', description: 'Latte da 5 L', ticket_id: null, queue_number: null, charge_id: null }
    server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/5\//, detail({
        document_type: 'TD24', series: 'D', issued_on: '2026-10-31', lines: [LINE, goods],
        checks: {
          errors: [{ status: 400, code: 'deferred_requires_ddt', detail: 'DDT.', line_number: 2 }],
          warnings: [{ code: 'invoice_late', severity: 'warning', days: 16, term_days: 12, effettuazione: '2026-11-08', ticket_id: 31 }],
          schema_version: '1.2.3',
        },
      })],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    expect(await within(flyout).findByTestId('einvoice-check-deferred_requires_ddt')).toHaveTextContent('la riga 2 non ce l\'ha')
    expect(within(flyout).getByTestId('einvoice-line-ddt-missing-2')).toHaveTextContent('DDT mancante')
    expect(within(flyout).queryByTestId('einvoice-line-ddt-missing-1')).toBeNull()
    expect(within(flyout).getByTestId('einvoice-check-invoice_late')).toHaveTextContent('16 giorni dall\'effettuazione della partita 12 del 08/11/26')
    expect(within(flyout).getByTestId('einvoice-generate')).toBeDisabled()
  })

  it('keeps the generation disabled while the date precedes the last invoice of the series, enabled once dated after it', async () => {
    const before = {
      errors: [{ status: 409, code: 'date_before_previous', detail: 'La data precede.', field: 'issued_on', previous_number: 'A/3', previous_date: '2026-11-20' }],
      warnings: [], schema_version: '1.2.3',
    }
    let current = detail({ issued_on: '2026-11-18', checks: before })
    const { writes } = server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/5\//, () => current],
      [/^GET \/einvoices\/\?/, page([BRIEF])],
      [/^PATCH \/einvoices\/5\//, ({ init }) => {
        current = detail({ issued_on: JSON.parse(init.body).issued_on, checks: { errors: [], warnings: [], schema_version: '1.2.3' } })
        return { ...current, warnings: [] }
      }],
    ])
    wrap(<EInvoicesPage user={office} />, '/einvoices?einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    // the checks of the detail: the text of the code with the invoice it would precede, never the server's
    expect(await within(flyout).findByTestId('einvoice-check-date_before_previous'))
      .toHaveTextContent('La data precede quella dell\'ultima fattura della serie (A/3 del 20/11/26)')
    expect(within(flyout).getByTestId('einvoice-generate')).toBeDisabled()
    expect(within(flyout).getByTestId('einvoice-generate')).toHaveAttribute('title', 'Risolvi prima i problemi elencati.')
    fireEvent.change(within(flyout).getByTestId('einvoice-form-date'), { target: { value: '2026-11-20' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ issued_on: '2026-11-20' })
    expect(await within(flyout).findByTestId('einvoice-checks-ok')).toBeInTheDocument()
    await waitFor(() => expect(within(flyout).getByTestId('einvoice-generate')).not.toBeDisabled())
  })
})

describe('a generated e-invoice', () => {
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
    expect(await within(modal).findByText('Da 10 a 200 caratteri.')).toBeInTheDocument()
    expect(writes).toEqual([])
    fireEvent.change(within(modal).getByTestId('einvoice-credit-note-reason'), { target: { value: 'Prezzo della molitura errato' } })
    fireEvent.click(within(modal).getByTestId('einvoice-credit-note-confirm'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/einvoices/5/credit-note/', body: { reason: 'Prezzo della molitura errato' } })
    expect(writes[0].body.issued_on).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('einvoice=6'))
    expect(await screen.findByTestId('einvoice-link-corrects')).toHaveTextContent('TD01 A/1 del 25/11/26')
  })

  it('says an invoice reversed by its credit note is credited, and offers no other credit note', async () => {
    const credited = {
      ...GENERATED, status: 'delivered', credited: true, actions: ['download', 'pdf'],
      credit_notes: [{ id: 6, document_type: 'TD04', status: 'delivered', number_text: 'A/2', issued_on: '2026-11-26' }],
    }
    server([
      [/^GET \/einvoices\/5\//, credited],
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?/, page([])],
    ])
    wrap(<EInvoicesPage user={admin} />, '/einvoices?tab=issued&einvoice=5')
    const flyout = await screen.findByTestId('einvoice-flyout')
    expect(await within(flyout).findByTestId('einvoice-credited')).toHaveTextContent('Stornata da nota di credito')
    expect(within(flyout).getByTestId('einvoice-credited-help')).toHaveTextContent('si possono fatturare di nuovo')
    expect(within(flyout).getByTestId('einvoice-link-credit-note-6')).toHaveTextContent('TD04 A/2 del 26/11/26')
    // `actions` no longer lists credit_note: the administrator does not see it either
    expect(within(flyout).queryByTestId('einvoice-credit-note')).toBeNull()
    cleanup()

    // a credit note still a draft: no other credit note, the invoice is not credited yet
    server([
      [/^GET \/einvoices\/5\//, { ...credited, credited: false, credit_notes: [{ id: 6, document_type: 'TD04', status: 'draft', number_text: null, issued_on: null }] }],
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?/, page([])],
    ])
    wrap(<EInvoicesPage user={admin} />, '/einvoices?tab=issued&einvoice=5')
    const again = await screen.findByTestId('einvoice-flyout')
    expect(await within(again).findByTestId('einvoice-link-credit-note-6')).toHaveTextContent('Bozza n. 6')
    expect(within(again).queryByTestId('einvoice-credited')).toBeNull()
    expect(within(again).queryByTestId('einvoice-credit-note')).toBeNull()
  })
})

describe('a new draft', () => {
  // GET /einvoices/candidates/: what the server says the customer can be billed for
  // each with its olives' kg and the gross of its charges (computed so far while open)
  const candidate = (fields) => ({
    ticket_id: 31, queue_number: 12, campaign: '2026/27', ticket_status: 'collected', charges_closed: true, olives_kg: '520.000',
    charges_total: '104.00', einvoice_id: null, einvoice_status: null, einvoice_document_type: null, einvoice_number_text: null, certified: null,
    ...fields,
  })
  const CANDIDATES = {
    customer_id: 7, customer_number: 'C0007', source: 'partita', limit: 200, results: [
      candidate({}),
      candidate({ ticket_id: 32, queue_number: 13, ticket_status: 'completed', charges_closed: false, olives_kg: '880.500', charges_total: '132.08' }),
      candidate({ ticket_id: 34, queue_number: 15, einvoice_id: 9, einvoice_status: 'sent', einvoice_document_type: 'TD01', einvoice_number_text: 'A/3', certified: '0.00' }),
      candidate({ ticket_id: 35, queue_number: 16, einvoice_id: 10, einvoice_status: 'draft', einvoice_document_type: 'TD24', charges_total: null }),
    ],
  }
  const routes = (extra = [], candidates = CANDIDATES) => [
    ...extra,
    [/^GET \/einvoices\/candidates\/\?customer_id=7&source=partita$/, candidates],
    [/^GET \/einvoices\/series\//, SERIES],
    [/^GET \/einvoices\/code-tables\//, TABLES],
    [/^GET \/einvoices\/\?/, page([])],
    [/^GET \/einvoices\/5\//, detail()],
    [/^GET \/einvoices\/9\//, { ...GENERATED, id: 9, status: 'sent', number_text: 'A/3' }],
  ]

  it('lists the candidates of the server: the open charges and the partite already on a live e-invoice cannot be chosen', async () => {
    const { reads } = server(routes())
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    expect(await within(flyout).findByLabelText('Partita 12 (2026/27) · 520 kg · addebiti chiusi: 104,00 €')).toBe(within(flyout).getByTestId('einvoice-new-ticket-31'))
    // still open: what its charges come to so far
    expect(within(flyout).getByLabelText('Partita 13 (2026/27) · 880,5 kg · addebiti aperti: 132,08 € finora')).toBe(within(flyout).getByTestId('einvoice-new-ticket-32'))
    // without a gross (a VAT rate unknown): the state alone
    expect(within(flyout).getByLabelText('Partita 16 (2026/27) · 520 kg · addebiti chiusi')).toBe(within(flyout).getByTestId('einvoice-new-ticket-35'))
    expect(within(flyout).getByTestId('einvoice-new-ticket-31')).not.toBeDisabled()
    expect(within(flyout).getByTestId('einvoice-new-ticket-32')).toBeDisabled() // charges open
    expect(within(flyout).getByTestId('einvoice-new-ticket-34')).toBeDisabled()
    expect(within(flyout).getByTestId('einvoice-new-ticket-34-billed')).toHaveTextContent('Già nella fattura TD01 A/3 (Inviata)')
    expect(within(flyout).queryByTestId('einvoice-new-ticket-34-certified')).toBeNull() // "0.00": nothing certified
    expect(within(flyout).getByTestId('einvoice-new-ticket-35')).toBeDisabled()
    expect(within(flyout).getByTestId('einvoice-new-ticket-35-billed')).toHaveTextContent('Già nella bozza TD24 n. 10 (Bozza)')
    expect(within(flyout).queryByTestId('einvoice-new-candidates-limit')).toBeNull()
    // one read of the server's candidates: never the queue nor the customer to guess them
    expect(reads().filter((path) => path.startsWith('/einvoices/candidates/'))).toEqual(['/einvoices/candidates/?customer_id=7&source=partita'])
    expect(reads().some((path) => path.startsWith('/queue-tickets/') || path.startsWith('/customers/'))).toBe(false)
    // the e-invoice that bills it opens in its flyout, the new draft closes
    fireEvent.click(within(flyout).getByTestId('einvoice-new-ticket-34-open'))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/einvoices?tab=all&einvoice=9'))
    expect(screen.queryByTestId('einvoice-new')).toBeNull()
    expect(await screen.findByTestId('einvoice-flyout')).toBeInTheDocument()
  })

  it('says the type\'s default series without naming it when the server does not', async () => {
    const unnamed = SERIES.map(({ default_for: _unused, ...row }) => row)
    server(routes([[/^GET \/einvoices\/series\//, unnamed]]))
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    await waitFor(() => expect(within(within(flyout).getByTestId('einvoice-new-series')).getByRole('option', { name: 'A · Fatture' })).toBeInTheDocument())
    expect(flyout).toHaveTextContent('Vuota: la serie predefinita del tipo di documento.')
    expect(flyout).not.toHaveTextContent('Predefinita: A')
  })

  it('says when the candidates cannot be read, and how many it lists at most', async () => {
    server(routes([[/^GET \/einvoices\/candidates\//, [{ detail: 'Errore interno.' }, 500]]]))
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    expect(await within(flyout).findByTestId('einvoice-new-candidates-error')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('einvoice-new-candidates-empty')).toBeNull()
    cleanup()

    server(routes([], { ...CANDIDATES, limit: 2, results: CANDIDATES.results.slice(0, 2) }))
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const again = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(again).getByTestId('einvoice-new-customer'))
    expect(await within(again).findByTestId('einvoice-new-candidates-limit')).toHaveTextContent('le 2 partite più recenti')
  })

  it('asks the administrator the reason as soon as a certified partita is chosen; the office cannot choose it', async () => {
    const certified = { ...CANDIDATES, results: [candidate({ certified: '104.00' })] }
    const { writes } = server(routes([[/^POST \/einvoices\/$/, [{ ...detail(), warnings: [] }, 201]]], certified))
    wrap(<EInvoicesPage user={admin} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    expect(await within(flyout).findByTestId('einvoice-new-ticket-31-certified')).toHaveTextContent('Già certificata per 104,00')
    expect(within(flyout).queryByTestId('einvoice-new-override')).toBeNull()
    fireEvent.click(within(flyout).getByTestId('einvoice-new-ticket-31'))
    expect(within(flyout).getByTestId('einvoice-new-override')).toBeInTheDocument()
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    expect(await within(flyout).findByTestId('einvoice-new-error')).toHaveTextContent('10')
    expect(writes).toEqual([])
    fireEvent.change(within(flyout).getByTestId('einvoice-new-override'), { target: { value: 'Documento FIC importato per errore' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ source: 'partita', document_type: 'TD01', ticket_ids: [31], override_reason: 'Documento FIC importato per errore' })
    cleanup()

    server(routes([], certified))
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const office_ = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(office_).getByTestId('einvoice-new-customer'))
    expect(await within(office_).findByTestId('einvoice-new-ticket-31')).toBeDisabled()
    expect(within(office_).getByTestId('einvoice-new-ticket-31-certified')).toHaveAttribute('title', 'Solo un amministratore può emettere la fattura di una partita già certificata.')
  })

  it('takes the self-invoice\'s partita among the candidates with a molenda delivered', async () => {
    const { writes, reads } = server(routes([
      [/^GET \/einvoices\/candidates\/\?customer_id=7&source=self_invoice$/, {
        customer_id: 7, customer_number: 'C0007', source: 'self_invoice', limit: 200, results: [{
          ticket_id: 41, queue_number: 20, campaign: '2026/27', ticket_status: 'collected', charges_closed: true, olives_kg: '520.000', charges_total: '104.00',
          einvoice_id: null, einvoice_status: null, einvoice_document_type: null, einvoice_number_text: null, molenda_kg: '4.800',
        }],
      }],
      [/^POST \/einvoices\/$/, [{ ...detail({ source: 'self_invoice', self_invoice: true, series: 'AF' }), warnings: [] }, 201]],
    ]))
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-source-self_invoice'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    await within(flyout).findByTestId('einvoice-new-ticket-41')
    const radio = within(flyout).getByLabelText('Partita 20 (2026/27) · 520 kg · addebiti chiusi: 104,00 € · molenda 4,8 kg')
    // the self-invoices' series, as the server names it
    expect(flyout).toHaveTextContent('Predefinita: AF · Autofatture.')
    expect(reads()).toContain('/einvoices/candidates/?customer_id=7&source=self_invoice')
    fireEvent.click(radio)
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ source: 'self_invoice', ticket_id: 41 })
  })

  it('lists the details of a refused draft under its error', async () => {
    server(routes([[/^POST \/einvoices\/$/, [{ code: 'schema_invalid', detail: 'XML non valido.', schema_version: '1.2.2', errors: [
      { path: 'DatiGenerali', message: 'Manca Numero.' }, { path: 'DatiPagamento', message: 'Manca Importo.' },
    ] }, 400]]]))
    wrap(<EInvoicesPage user={admin} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    fireEvent.click(await within(flyout).findByTestId('einvoice-new-ticket-31'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    const error = await within(flyout).findByTestId('einvoice-new-error')
    expect(error).toHaveTextContent('Il file della fattura non supera la validazione dello schema 1.2.2.')
    expect(within(error).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['DatiGenerali: Manca Numero.', 'DatiPagamento: Manca Importo.'])
  })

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
    expect(within(flyout).getByLabelText('Partita 12 (2026/27) · 520 kg · addebiti chiusi: 104,00 €')).toBe(ticket)
    // the default series of a TD01, as the server names it (`default_for`)
    expect(flyout).toHaveTextContent('Predefinita: A · Fatture.')
    expect(within(flyout).getByTestId('einvoice-new-ticket-32')).toBeDisabled() // charges open
    // a TD01 of partite: the server dates it at the effettuazione when the field is empty
    expect(flyout).toHaveTextContent('Vuota: il giorno dell\'effettuazione')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    expect(await within(flyout).findByTestId('einvoice-new-error')).toHaveTextContent('Scegli la partita da fatturare.')
    expect(writes).toEqual([])

    fireEvent.click(ticket)
    fireEvent.change(within(flyout).getByTestId('einvoice-new-type'), { target: { value: 'TD24' } })
    // a TD24 goes to the series D by default, which the series list offers
    expect(flyout).toHaveTextContent('Predefinita: D · Fatture differite (TD24).')
    expect(within(within(flyout).getByTestId('einvoice-new-series')).getByRole('option', { name: 'D · Fatture differite (TD24)' })).toBeInTheDocument()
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

  it('picks the source with a button each, and a by-product sale by its radio', async () => {
    const SALE = { id: 61, sold_on: '2026-11-20', amount: '35.00', kg: '500.00', voided_at: null }
    const { writes } = server(routes([
      [/^GET \/byproducts\/sales\/\?customer_id=7&without_document=1&page_size=100$/, { count: 1, page: 1, page_size: 100, results: [SALE] }],
      [/^POST \/einvoices\/$/, [{ ...detail({ source: 'byproduct_sale' }), warnings: [] }, 201]],
    ]))
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    const source = within(flyout).getByTestId('einvoice-new-source-byproduct_sale')
    expect(source.tagName).toBe('BUTTON')
    expect(within(flyout).getByTestId('einvoice-new-source-partita')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(source)
    expect(source).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    // the radio's subject on its root: the input and the label inside it
    const sale = await within(flyout).findByTestId('einvoice-new-sale-61')
    expect(sale.tagName).toBe('DIV')
    fireEvent.click(within(sale).getByRole('radio'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ source: 'byproduct_sale', document_type: 'TD01', sale_id: 61 })
  })

  // the customer's discarded invoices (GET /einvoices/?status=discarded&customer_id=7): `replaceable` and `replaced_by_id`
  // in the rows and the details, the action `replace` in the details
  const discarded = (fields) => detail({
    status: 'discarded', source: 'free', year: 2026, number: 1, number_text: 'A/1', issued_on: '2026-11-20', total_amount: '21.63',
    actions: ['download', 'pdf', 'replace'], replaceable: true, replaced_by_id: null,
    checks: undefined, discarded_at: '2026-11-24T10:00:00+01:00', discard_reason: 'Partita IVA del cliente da correggere', ...fields,
  })
  const brief = ({ id, document_type, source, status, self_invoice, number_text, issued_on, total_amount, replaceable, replaced_by_id }) => ({
    ...BRIEF, id, document_type, source, status, self_invoice, number_text, issued_on, total_amount, replaceable, replaced_by_id,
  })
  const DISCARDED = [
    discarded({ id: 20, replaced_by: [{ id: 30, document_type: 'TD01', status: 'discarded', number_text: 'A/4', issued_on: '2026-11-22' }] }),
    discarded({ id: 21, number_text: 'A/2', replaced_by: [{ id: 31, document_type: 'TD01', status: 'draft', number_text: null, issued_on: null }],
      replaceable: false, replaced_by_id: 31, actions: ['download', 'pdf'] }),
    discarded({ id: 22, document_type: 'TD04', source: 'credit_note', number_text: 'A/3' }),
    discarded({ id: 23, source: 'self_invoice', self_invoice: true, series: 'AF', number_text: 'AF/1', total_amount: '50.00' }),
    // the members' settlement: a self-invoice too, but only its own source replaces it
    discarded({ id: 24, source: 'member_settlement', self_invoice: true, series: 'AS', number_text: 'AS/1', total_amount: '80.00' }),
  ]
  const discardedRoutes = DISCARDED.map((row) => [new RegExp(`^GET /einvoices/${row.id}/$`), row])
  const replaceableRoutes = [
    [/^GET \/einvoices\/\?status=discarded&customer_id=7&page_size=200$/, page(DISCARDED.map(brief))],
    ...discardedRoutes,
  ]
  const optionsOf = (select) => within(select).getAllByRole('option').map((option) => [option.value, option.textContent.replace(/\s/g, ' ')])

  it('offers only the discarded invoices of the customer the server accepts as replaced, and sends the one chosen', async () => {
    const { reads, writes } = server(routes([...replaceableRoutes, [/^POST \/einvoices\/$/, [{ ...detail(), warnings: [] }, 201]]]))
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    expect(within(flyout).queryByTestId('einvoice-new-replaces')).toBeNull()
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    const select = await within(flyout).findByTestId('einvoice-new-replaces')
    expect(select).toBe(within(flyout).getByLabelText('Sostituisce la fattura annullata'))
    // 21 is replaced by a live draft, 22 is a credit note, 23 a self-invoice: an invoice of partite replaces neither
    expect(optionsOf(select)).toEqual([['', 'Nessuna'], ['20', 'TD01 A/1 del 20/11/26 · 21,63 €']])
    expect(select).toHaveValue('')
    // the list says which are replaceable: no invoice is read one by one
    expect(reads().filter((path) => /^\/einvoices\/\d+\/$/.test(path))).toEqual([])
    fireEvent.click(await within(flyout).findByTestId('einvoice-new-ticket-31'))
    fireEvent.change(select, { target: { value: '20' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ source: 'partita', document_type: 'TD01', ticket_ids: [31], replaces_id: 20 })

    // a self-invoice replaces a self-invoice: the choice of another kind is never sent
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const again = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(again).getByTestId('einvoice-new-source-self_invoice'))
    fireEvent.click(within(again).getByTestId('einvoice-new-customer'))
    expect(optionsOf(await within(again).findByTestId('einvoice-new-replaces'))).toEqual([['', 'Nessuna'], ['23', 'TD01 AF/1 del 20/11/26 · 50,00 €']])
  })

  it('never offers the members\' series to a new self-invoice, even to an administrator who sees it', async () => {
    server(routes([[/^GET \/einvoices\/series\//, MEMBER_SERIES]]))
    wrap(<EInvoicesPage user={admin} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-source-self_invoice'))
    await waitFor(() => expect(seriesValues(within(flyout).getByTestId('einvoice-new-series'))).toEqual(['', 'AF']))
  })

  it('leaves the choice to the server when the office makes none', async () => {
    const { writes } = server(routes([...replaceableRoutes, [/^POST \/einvoices\/$/, [{ ...detail(), warnings: [] }, 201]]]))
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    expect(await within(flyout).findByTestId('einvoice-new-replaces')).toHaveAccessibleDescription(/si collega da sola la fattura annullata/)
    fireEvent.click(await within(flyout).findByTestId('einvoice-new-ticket-31'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).not.toHaveProperty('replaces_id')
  })

  it('shows the server\'s refusal of the replaced invoice under its field, with the invoice that replaces it', async () => {
    server(routes([...replaceableRoutes, [/^POST \/einvoices\/$/, [{
      detail: 'La fattura scartata ha già una fattura che la sostituisce.', code: 'already_replaced', field: 'replaces_id', einvoice_id: 31,
    }, 409]]]))
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    const select = await within(flyout).findByTestId('einvoice-new-replaces')
    fireEvent.click(await within(flyout).findByTestId('einvoice-new-ticket-31'))
    fireEvent.change(select, { target: { value: '20' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    await waitFor(() => expect(select).toHaveAttribute('aria-invalid', 'true'))
    // Mantine names the error in the field's description
    expect(select).toHaveAccessibleDescription(expect.stringContaining("La fattura scartata è già sostituita da un'altra."))
    expect(within(flyout).queryByTestId('einvoice-new-error')).toBeNull()
    fireEvent.click(within(flyout).getByTestId('einvoice-new-replaces-open'))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/einvoices?tab=all&einvoice=31'))
  })

  it('says when the customer\'s voided invoices cannot be read, and reads them again', async () => {
    let attempts = 0
    const { reads } = server(routes([
      [/^GET \/einvoices\/\?status=discarded/, () => {
        attempts += 1
        return attempts === 1 ? [{ detail: 'Errore interno.' }, 500] : page(DISCARDED.slice(0, 1).map(brief))
      }],
      ...discardedRoutes,
    ]))
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-new-open'))
    const flyout = await screen.findByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    expect(await within(flyout).findByTestId('einvoice-new-replaces-error')).toHaveTextContent('Errore interno.')
    expect(within(flyout).queryByTestId('einvoice-new-replaces')).toBeNull()
    fireEvent.click(within(flyout).getByTestId('einvoice-new-replaces-error-retry'))
    expect(optionsOf(await within(flyout).findByTestId('einvoice-new-replaces')).map(([value]) => value)).toEqual(['', '20'])
    expect(reads().filter((path) => path.startsWith('/einvoices/?status=discarded'))).toHaveLength(2)
  })

  it('opens the replacement of a discarded invoice with its source, its customer and the invoice it replaces', async () => {
    const { writes } = server(routes([
      ...replaceableRoutes,
      [/^GET \/delivery-notes\//, page([])],
      [/^POST \/einvoices\/$/, [{ ...detail({ id: 40, source: 'free', replaces: { id: 20, document_type: 'TD01', status: 'discarded', number_text: 'A/1', issued_on: '2026-11-20' } }), warnings: [] }, 201]],
      [/^GET \/einvoices\/40\/$/, detail({ id: 40, source: 'free' })],
    ]))
    wrap(<EInvoicesPage user={office} />, '/einvoices?tab=rejected&einvoice=20')
    const drawer = await screen.findByTestId('einvoice-flyout')
    fireEvent.click(await within(drawer).findByTestId('einvoice-replace'))
    const flyout = await screen.findByTestId('einvoice-new')
    await waitFor(() => expect(screen.queryByTestId('einvoice-flyout')).toBeNull())
    expect(within(flyout).getByTestId('einvoice-new-source-free')).toHaveAttribute('aria-pressed', 'true')
    expect(await within(flyout).findByTestId('einvoice-new-replaces')).toHaveValue('20')
    fireEvent.change(within(flyout).getByTestId('einvoice-line-0-description'), { target: { value: 'Lavaggio olive' } })
    fireEvent.change(within(flyout).getByTestId('einvoice-line-0-quantity'), { target: { value: '1' } })
    fireEvent.change(within(flyout).getByTestId('einvoice-line-0-price'), { target: { value: '21,63' } })
    fireEvent.change(within(flyout).getByTestId('einvoice-line-0-rate'), { target: { value: '4' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ source: 'free', customer_id: 7, replaces_id: 20 })
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('einvoice=40'))
  })

  it('offers the replacement only for a discarded invoice no live invoice replaces, of a source a new draft makes', async () => {
    for (const id of [21, 22]) {
      cleanup()
      server(routes(replaceableRoutes))
      wrap(<EInvoicesPage user={office} />, `/einvoices?tab=rejected&einvoice=${id}`)
      const drawer = await screen.findByTestId('einvoice-flyout')
      await within(drawer).findByTestId('einvoice-download-xml')
      expect(within(drawer).queryByTestId('einvoice-replace')).toBeNull()
    }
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

describe('the lists that only fill a select', () => {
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
    fireEvent.focus(within(rt).getByTestId('einvoice-rt-original'))
    expect(await within(rt).findByText(/Impossibile cercare i documenti commerciali\. \(HTTP 500\)/)).toBeInTheDocument()
    unmount()
  })
})

describe('the SdI receipts from the page', () => {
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

  it('takes signed receipts (.p7m) and says why each file is refused: the reason, the missing Hash, the archive', async () => {
    const { writes } = server([
      [/^GET \/einvoices\/series\//, SERIES],
      [/^GET \/einvoices\/\?/, page([])],
      [/^POST \/einvoices\/receipts\//, [{
        imported: 1,
        results: [
          { ok: true, receipt: { id: 8, kind: 'RC' }, einvoice: { ...BRIEF, status: 'delivered', number_text: 'A/1', issued_on: '2026-11-25' },
            warnings: [{ code: 'receipt_hash_signed_file', severity: 'info', file_name: 'IT01234567897_00001.xml.p7m' }] },
          { ok: false, status: 400, error: { detail: 'Il file contiene una dichiarazione DOCTYPE.', code: 'receipt_invalid', reason: 'doctype' } },
          { ok: false, status: 400, error: { detail: 'La ricevuta non riporta l\'impronta.', code: 'receipt_hash_missing', einvoice_id: 5, kind: 'NS' } },
          { ok: false, status: 400, error: { detail: 'Contenuto diverso.', code: 'file_content_mismatch' } },
        ],
      }, 201]],
    ])
    wrap(<EInvoicesPage user={office} />)
    fireEvent.click(screen.getByTestId('einvoice-receipts-open'))
    const modal = await screen.findByTestId('einvoice-receipts-modal')
    const input = within(modal).getByTestId('einvoice-receipts-file')
    expect(input.getAttribute('accept').split(',')).toEqual(expect.arrayContaining(['.xml', '.p7m']))
    expect(modal).toHaveTextContent('Ricevute XML o .p7m')
    const files = ['IT01234567897_00001_RC_001.xml.p7m', 'doctype.xml', 'senza-hash.xml', 'busta.xml']
      .map((name) => new File(['x'], name))
    fireEvent.change(input, { target: { files } })
    fireEvent.click(within(modal).getByTestId('einvoice-receipts-send'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body.getAll('file').map((file) => file.name)).toEqual(files.map((file) => file.name))
    const signed = await within(modal).findByTestId('einvoice-receipt-result-0')
    expect(signed).toHaveAttribute('data-ok', 'true')
    expect(signed).toHaveTextContent('IT01234567897_00001_RC_001.xml.p7m')
    expect(signed).toHaveTextContent('la sua impronta è quella della busta firmata')
    expect(within(modal).getByTestId('einvoice-receipt-result-1')).toHaveTextContent('dichiarazione DOCTYPE o un\'entità')
    expect(within(modal).getByTestId('einvoice-receipt-result-2')).toHaveTextContent('Notifica di scarto senza l\'impronta (Hash) del file inviato')
    expect(within(modal).getByTestId('einvoice-receipt-result-3')).toHaveTextContent('Il contenuto del file non corrisponde alla sua estensione.')
    expect(within(modal).getByTestId('einvoice-receipts-imported')).toHaveTextContent('1 ricevuta importata.')
  })
})

describe('the commercial document of the RT', () => {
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
    expect(await screen.findByText('Documento commerciale 0012-0034 registrato.')).toBeInTheDocument()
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

  it('names its date the document\'s, not an invoice\'s', async () => {
    server([])
    wrap(<RtDocumentFlyout user={office} onClose={vi.fn()} />)
    const rt = await screen.findByTestId('einvoice-rt')
    expect(within(rt).getByLabelText('Data del documento')).toBe(within(rt).getByTestId('einvoice-rt-date'))
    expect(within(rt).queryByLabelText('Data della fattura')).toBeNull()
  })

  const SALE_DOCUMENT = {
    id: 70, kind: 'commercial', number: '0012-0034', rt_serial: 'RT1', issued_on: '2026-11-20', amount: '50.00', customer_id: 7, voided: false,
    rt_document_kind: 'sale', rt_original_id: null, amount_cash: '30.00', amount_electronic: '20.00', amount_not_collected: '0.00', linkable: true, einvoice_id: null,
  }
  const VOID_DOCUMENT = { ...SALE_DOCUMENT, id: 71, number: '0012-0035', rt_document_kind: 'void', rt_original_id: 69, linkable: false }

  // the original among the sales of the search (a void is never an original), picked in the combo box
  async function pickOriginal(rt) {
    fireEvent.click(within(rt).getByTestId('einvoice-rt-kind-void'))
    fireEvent.focus(within(rt).getByTestId('einvoice-rt-original'))
    const option = await screen.findByRole('option', { name: /0012-0034/ })
    expect(screen.queryByRole('option', { name: /0012-0035/ })).toBeNull()
    fireEvent.click(option)
  }

  it('starts a void from the original\'s amounts and never dates it before the original', async () => {
    const { writes } = server([[/^GET \/fiscal-documents\/\?/, { count: 2, results: [SALE_DOCUMENT, VOID_DOCUMENT] }]])
    wrap(<RtDocumentFlyout user={admin} onClose={vi.fn()} />)
    const rt = await screen.findByTestId('einvoice-rt')
    await pickOriginal(rt)
    // the split by payment of the original (decimal strings of the list)
    await waitFor(() => expect(within(rt).getByTestId('einvoice-rt-cash')).toHaveValue('30,00'))
    expect(within(rt).getByTestId('einvoice-rt-electronic')).toHaveValue('20,00')
    expect(within(rt).getByTestId('einvoice-rt-total')).toHaveTextContent('50,00')
    expect(within(rt).getByTestId('einvoice-rt-date')).toHaveAttribute('min', '2026-11-20')
    expect(rt).toHaveTextContent('Non prima del 20/11/26')
    fireEvent.change(within(rt).getByTestId('einvoice-rt-serial'), { target: { value: 'RT1' } })
    fireEvent.change(within(rt).getByTestId('einvoice-rt-number'), { target: { value: '0012-0040' } })
    fireEvent.change(within(rt).getByTestId('einvoice-rt-date'), { target: { value: '2026-11-19' } })
    fireEvent.click(within(rt).getByTestId('einvoice-rt-save'))
    expect(await within(rt).findByText('Annullo e reso non possono precedere il documento originale del 20/11/26.')).toBeInTheDocument()
    expect(within(rt).getByTestId('einvoice-rt-error')).toHaveTextContent('Correggi i campi evidenziati.')
    expect(writes).toEqual([])
  })

  it('shows the refusals of the server on the fields they name', async () => {
    let answer = [{ detail: 'Annullo e reso non possono precedere il documento originale.', code: 'date_before_original', field: 'issued_on', original_date: '2026-11-21' }, 400]
    const { writes } = server([
      [/^GET \/fiscal-documents\/\?/, { count: 1, results: [SALE_DOCUMENT] }],
      [/^POST \/rt-documents\//, () => answer],
    ])
    wrap(<RtDocumentFlyout user={admin} onClose={vi.fn()} />)
    const rt = await screen.findByTestId('einvoice-rt')
    await pickOriginal(rt)
    fireEvent.change(within(rt).getByTestId('einvoice-rt-serial'), { target: { value: 'RT1' } })
    fireEvent.change(within(rt).getByTestId('einvoice-rt-number'), { target: { value: '0012-0040' } })
    fireEvent.click(within(rt).getByTestId('einvoice-rt-customer'))
    fireEvent.click(within(rt).getByTestId('einvoice-rt-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ rt_document_kind: 'void', rt_original_id: 70, customer_id: 7, amount_cash: '30.00', amount_electronic: '20.00' })
    expect(await within(rt).findByText('Annullo e reso non possono precedere il documento originale del 21/11/26.')).toBeInTheDocument()
    expect(within(rt).getByTestId('einvoice-rt-error')).toHaveTextContent('Correggi i campi evidenziati.')
    // a new date clears its error; the customer's refusal goes under the customer
    fireEvent.change(within(rt).getByTestId('einvoice-rt-date'), { target: { value: '2026-11-22' } })
    expect(within(rt).queryByText(/del 21\/11\/26/)).toBeNull()
    answer = [{ detail: 'Il documento originale è di un altro cliente.', code: 'rt_customer_mismatch', field: 'customer_id', rt_original_id: 70 }, 400]
    fireEvent.click(within(rt).getByTestId('einvoice-rt-save'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(await within(rt).findByText('Il documento originale è di un altro cliente: scegli il suo cliente o lascia vuoto il campo.')).toBeInTheDocument()
  })

  it('never offers a counter sale\'s document as an original, and points to the counter on the sale\'s day', async () => {
    // a voided sale's document is still the counter's: retail_sale_id, not the confirmed sales counted
    const counter = { ...SALE_DOCUMENT, id: 72, number: '0012-0036', retail_sales_count: 0, retail_sale_id: 21, issued_on: '2026-11-19', sold_on: '2026-11-18' }
    server([[/^GET \/fiscal-documents\/\?/, { count: 2, results: [SALE_DOCUMENT, counter] }]])
    wrap(<RtDocumentFlyout user={admin} onClose={vi.fn()} />)
    const rt = await screen.findByTestId('einvoice-rt')
    fireEvent.click(within(rt).getByTestId('einvoice-rt-kind-return'))
    fireEvent.focus(within(rt).getByTestId('einvoice-rt-original'))
    const option = await screen.findByRole('option', { name: /0012-0036/ })
    expect(option).toHaveTextContent('vendita al banco')
    expect(option).toHaveAttribute('data-combobox-disabled', 'true')
    expect(screen.getByRole('option', { name: /0012-0034/ })).not.toHaveAttribute('data-combobox-disabled')
    expect(within(rt).getByTestId('einvoice-rt-counter-hint')).toHaveTextContent('Le vendite al banco si annullano e si rendono dal Banco.')
    fireEvent.click(within(rt).getByTestId('einvoice-rt-counter-open'))
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/retail\?tab=sales&date=2026-11-18$/)
  })

  it('tells the counter\'s action when the server refuses the original of a counter sale', async () => {
    const answer = { detail: 'Il documento è di una vendita al banco.', code: 'use_source_action', document_id: 70, retail_sale_id: 21, action: 'void_retail_sale' }
    const { writes } = server([
      [/^GET \/fiscal-documents\/\?/, { count: 1, results: [SALE_DOCUMENT] }],
      [/^POST \/rt-documents\//, [answer, 409]],
    ])
    wrap(<RtDocumentFlyout user={admin} onClose={vi.fn()} />)
    const rt = await screen.findByTestId('einvoice-rt')
    await pickOriginal(rt)
    fireEvent.change(within(rt).getByTestId('einvoice-rt-serial'), { target: { value: 'RT1' } })
    fireEvent.change(within(rt).getByTestId('einvoice-rt-number'), { target: { value: '0012-0040' } })
    fireEvent.click(within(rt).getByTestId('einvoice-rt-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    const error = await within(rt).findByTestId('einvoice-rt-error')
    expect(error).toHaveTextContent('Il documento è della vendita al banco n. 21: annulla la vendita dal Banco, che registra anche il documento di annullo.')
    // a document row without the sale's day: the document's own
    fireEvent.click(within(error).getByTestId('einvoice-rt-error-counter-open'))
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/retail\?tab=sales&date=2026-11-20$/)
  })
})

describe('the customer\'s FatturaPA data', () => {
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

  it('reads the customer again from the retry of a failed read', async () => {
    let down = true
    server([
      [/^GET \/einvoices\/code-tables\//, TABLES],
      [/^GET \/customers\/7\//, () => (down ? [{ detail: 'Errore interno' }, 500] : CUSTOMER)],
      [/^GET \/einvoices\/customers\/7\/check\//, CHECK],
    ])
    wrap(<CustomerEInvoicePanel customer={{ id: 7 }} user={office} />)
    expect(await screen.findByTestId('einvoice-customer-error')).toBeInTheDocument()
    const retry = screen.getByTestId('einvoice-customer-retry')
    expect(retry).toHaveTextContent('Riprova')
    down = false
    fireEvent.click(retry)
    expect(await screen.findByTestId('einvoice-customer-channel')).toHaveTextContent('Codice destinatario 0000000')
    expect(screen.queryByTestId('einvoice-customer-error')).toBeNull()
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

describe('the mill\'s FatturaPA data and the e-invoicing policy', () => {
  const SETTINGS = {
    legal_name: 'Frantoio', vat_number: '01234567897', fiscal_regime_code: '', seat_address: '', seat_street_number: '', seat_postal_code: '', seat_city: '',
    seat_province: '', seat_country_code: 'IT', rea_office: '', rea_number: '', share_capital: null, sole_shareholder: '', liquidation_status: '', iban: '',
    sdi_recipient_code: '', pec: '',
  }

  it('saves only the mill fields that changed, checked as the server does', async () => {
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

  it('keeps the share capital as wide as an amount, not as the form', async () => {
    server([[/^GET \/einvoices\/code-tables\//, TABLES], [/^GET \/app-settings\//, { ...SETTINGS, share_capital: '10000.00' }]])
    wrap(<MillEInvoiceDataPanel user={admin} />)
    const capital = await screen.findByTestId('settings-einvoice-share_capital')
    expect(capital).toHaveValue('10000,00')
    expect(capital.closest('.mantine-InputWrapper-root').style.maxWidth).toContain('20rem')
  })

  it('is not shown to the office', () => {
    const { fetchMock } = server([])
    const { container } = render(<UiProvider env="test"><MillEInvoiceDataPanel user={office} /></UiProvider>)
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

  it('reads the policy again from the retry of a failed read', async () => {
    const POLICY = { einvoice_adapter: 'manual_xml_v1', rt_adapter: 'manual', einvoice_retention_years: 10, bollo_charged_to_customer: false, updated_at: null, updated_by_username: null }
    let down = true
    server([[/^GET \/admin-policy\/einvoicing\//, () => (down ? [{ detail: 'Errore interno' }, 500] : POLICY)]])
    wrap(<EInvoicingPolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-einvoicing-error')).toBeInTheDocument()
    const retry = screen.getByTestId('policy-einvoicing-retry')
    expect(retry).toHaveTextContent('Riprova')
    down = false
    fireEvent.click(retry)
    expect(await screen.findByTestId('policy-einvoicing-adapter')).toHaveValue('manual_xml_v1')
    expect(screen.queryByTestId('policy-einvoicing-error')).toBeNull()
  })

  it('shows the adapters that exist, read-only, and never sends them back', async () => {
    const POLICY = {
      einvoice_adapter: 'manual_xml_v1', rt_adapter: 'manual', einvoice_retention_years: 10, bollo_charged_to_customer: false, updated_at: null,
      updated_by_username: null, adapters: ['manual_xml_v1'], rt_adapters: ['manual'],
    }
    const { writes } = server([
      [/^GET \/admin-policy\/einvoicing\//, POLICY],
      [/^PATCH \/admin-policy\/einvoicing\//, ({ init }) => ({ ...POLICY, ...JSON.parse(init.body) })],
    ])
    wrap(<EInvoicingPolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-einvoicing-adapters')).toHaveTextContent('Disponibili: manual_xml_v1.')
    expect(screen.getByTestId('policy-einvoicing-rt-adapters')).toHaveTextContent('Disponibili: manual.')
    fireEvent.change(screen.getByTestId('policy-einvoicing-retention'), { target: { value: '12' } })
    fireEvent.click(screen.getByTestId('policy-einvoicing-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ einvoice_retention_years: 12 })
    expect(await screen.findByTestId('policy-einvoicing-saved')).toBeInTheDocument()
    // after the answer (which names them again) a new save still sends only what changed
    fireEvent.click(screen.getByTestId('policy-einvoicing-bollo'))
    fireEvent.click(screen.getByTestId('policy-einvoicing-save'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body).toEqual({ bollo_charged_to_customer: true })
    expect(writes.some((write) => 'adapters' in write.body || 'rt_adapters' in write.body)).toBe(false)
  })
})
