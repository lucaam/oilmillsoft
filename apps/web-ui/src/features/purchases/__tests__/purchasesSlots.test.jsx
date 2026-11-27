import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))
vi.mock('../../../components/CustomerComboBox', () => ({
  default: ({ onChange, 'data-test-subj': subj }) => <button type="button" data-test-subj={subj} onClick={() => onChange(7)}>pick</button>,
}))

import i18n from '../../../i18n'
import CompleteDialog from '../../../pages/queue/CompleteDialog'
import AdvanceDialog from '../../../pages/queue/AdvanceDialog'
import { matchesSearch } from '../../../pages/queue/queueModel'
import NewEInvoiceFlyout from '../../einvoicing/NewEInvoiceFlyout'
import { checkDetail, checkLabel } from '../../sian/SianChecks'

// WH-P in the shared pages (parere-ondata-h.md §1): the completion of an own partita into a tank of
// the mill, its name in the dialogs and the board's search, the new e-invoice sources (bulk sale,
// purchase self-invoice), the SIAN olive stock check.
const office = { id: 3, role: 'office' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const t = i18n.getFixedT('it')

function server(routes) {
  const writes = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path: full, body: init.body ? JSON.parse(init.body) : null })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? method === 'GET' && full.startsWith(pattern) : pattern.test(`${method} ${full}`)) {
        return Array.isArray(answer) && typeof answer[1] === 'number' ? response(answer[0], answer[1]) : response(answer)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  }))
  return { writes }
}
const wrap = (node) => render(<EuiProvider colorMode="light"><MemoryRouter>{node}</MemoryRouter></EuiProvider>)

const OWN = {
  id: 40, queue_number: 21, status: 'milling', account: 'own', customer: null, olives_kg: '2000.00', provenance: null,
  batch: { id: 9, started_at: '2026-11-26T08:00:00+01:00', completed_at: null, oil_kg: null, oil_liters: null, sian_mode: '', storage_tank: null },
}
const TANKS = page([
  { id: 5, code: 'P1', name: 'Botte del frantoio', sian_code: '', free_liters: '15000.00', retired_at: null, origins: [] },
  { id: 6, code: 'P9', name: 'Ritirata', sian_code: '', free_liters: '0.00', retired_at: '2026-01-01T00:00:00Z', origins: [] },
])

afterEach(() => vi.unstubAllGlobals())

describe('the completion of an own partita', { timeout: 20_000 }, () => {
  it('names the partita "Conto proprio" and sends the oil with destination own and the tank of the mill', async () => {
    server([['/storage-tanks/', TANKS]])
    const onSubmit = vi.fn()
    wrap(<CompleteDialog ticket={OWN} user={office} onSubmit={onSubmit} onClose={vi.fn()} />)
    const dialog = screen.getByTestId('queue-complete-dialog')
    expect(dialog).toHaveTextContent('Conto proprio')
    // no T0A or T0B for the mill's own oil: a tank of the mill, required
    expect(within(dialog).queryByTestId('stock-destination')).toBeNull()
    const field = within(dialog).getByTestId('own-destination-field')
    expect(field).toHaveTextContent('Scegli la botte del frantoio.')
    await waitFor(() => expect(within(dialog).getByTestId('own-destination-field')).not.toHaveAttribute('data-loading'))
    fireEvent.click(within(dialog).getByTestId('own-destination-tank'))
    expect(await screen.findByTestId('own-destination-tank-option-P1')).toBeInTheDocument()
    expect(screen.queryByTestId('own-destination-tank-option-P9')).toBeNull() // retired: no loads
    fireEvent.click(screen.getByTestId('own-destination-tank-option-P1'))
    fireEvent.click(within(dialog).getByTestId('oil-unit-kg'))
    fireEvent.change(within(dialog).getByTestId('queue-batch-kg'), { target: { value: '300' } })
    fireEvent.click(within(dialog).getByTestId('queue-complete-submit'))
    expect(onSubmit).toHaveBeenCalledWith({ value: '300', unit: 'kg' }, { destination: 'own', tank_id: 5 })
  })

  it('warns before the completion when the tank chosen is reserved for the customers\' oil, without blocking it', async () => {
    server([['/storage-tanks/', page([
      { id: 5, code: 'P1', name: 'Botte del frantoio', sian_code: '', free_liters: '15000.00', retired_at: null, origins: [], reserved_for: 'own' },
      { id: 7, code: 'C3', name: 'Clienti', sian_code: '', free_liters: '9000.00', retired_at: null, origins: [], reserved_for: 'third_party' },
    ])]])
    const onSubmit = vi.fn()
    wrap(<CompleteDialog ticket={OWN} user={office} onSubmit={onSubmit} onClose={vi.fn()} />)
    const dialog = screen.getByTestId('queue-complete-dialog')
    await waitFor(() => expect(within(dialog).getByTestId('own-destination-field')).not.toHaveAttribute('data-loading'))
    fireEvent.click(within(dialog).getByTestId('own-destination-tank'))
    expect(await screen.findByTestId('own-destination-tank-option-C3')).toHaveTextContent("riservata all'olio dei clienti")
    expect(screen.getByTestId('own-destination-tank-option-P1')).not.toHaveTextContent('riservata')
    fireEvent.click(screen.getByTestId('own-destination-tank-option-C3'))
    expect(await within(dialog).findByTestId('own-destination-reserved')).toHaveTextContent("La botte C3 è riservata all'olio dei clienti")
    fireEvent.click(within(dialog).getByTestId('oil-unit-kg'))
    fireEvent.change(within(dialog).getByTestId('queue-batch-kg'), { target: { value: '300' } })
    fireEvent.click(within(dialog).getByTestId('queue-complete-submit'))
    expect(onSubmit).toHaveBeenCalledWith({ value: '300', unit: 'kg' }, { destination: 'own', tank_id: 7 }) // a warning, never a block
  })

  it('says nothing about a reservation the tanks do not carry yet', async () => {
    server([['/storage-tanks/', TANKS]])
    wrap(<CompleteDialog ticket={OWN} user={office} onSubmit={vi.fn()} onClose={vi.fn()} />)
    const dialog = screen.getByTestId('queue-complete-dialog')
    await waitFor(() => expect(within(dialog).getByTestId('own-destination-field')).not.toHaveAttribute('data-loading'))
    fireEvent.click(within(dialog).getByTestId('own-destination-tank'))
    fireEvent.click(await screen.findByTestId('own-destination-tank-option-P1'))
    await waitFor(() => expect(within(dialog).getByTestId('own-destination-tank')).toHaveTextContent('P1'))
    expect(within(dialog).queryByTestId('own-destination-reserved')).toBeNull()
  })

  it('shows a refusal about the tank on its field', () => {
    server([['/storage-tanks/', TANKS]])
    wrap(<CompleteDialog ticket={OWN} user={office} destinationError="Scegli la botte del frantoio." onSubmit={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByTestId('own-destination-field')).toHaveTextContent('Scegli la botte del frantoio.')
    expect(screen.queryByTestId('queue-dialog-error')).toBeNull()
  })

  it('says "Conto proprio" in the advance preview, never a missing customer', () => {
    server([['/storage-tanks/', TANKS]])
    wrap(<AdvanceDialog preview={{ completed: OWN, started: [] }} user={office} onConfirm={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByTestId('queue-advance-preview')).toHaveTextContent('#21 (Conto proprio)')
    expect(screen.getByTestId('own-destination-field')).toBeInTheDocument()
  })

  it('finds an own partita on the board by "conto proprio"', () => {
    expect(matchesSearch(OWN, 'conto proprio', t('purchases.account.own'))).toBe(true)
    expect(matchesSearch(OWN, 'C0004', t('purchases.account.own'))).toBe(false)
    expect(matchesSearch({ ...OWN, account: 'third_party', customer: { customer_number: 'C0004' } }, 'conto', t('purchases.account.own'))).toBe(false)
  })
})

describe('the new e-invoice sources of the own account', { timeout: 20_000 }, () => {
  const SERIES = [
    { code: 'A', description: 'Fatture', self_invoice: false, document_types: ['TD01', 'TD24'], is_active: true, default_for: ['TD01'] },
    { code: 'AF', description: 'Autofatture', self_invoice: true, document_types: ['TD01'], is_active: true, default_for: ['TD01'] },
  ]

  it('self-invoices the approved intakes and the oil bought from an exempt producer, a TD01 in the AF series', async () => {
    const { writes } = server([
      [/^POST \/einvoices\/$/, [{ id: 70, status: 'draft' }, 201]],
      ['/einvoices/series/', SERIES],
      // a backend whose candidates do not list this source yet: the rows come unmarked
      ['/einvoices/candidates/', [{ code: 'invalid_source', detail: 'Origine: partita o self_invoice.', field: 'source' }, 400]],
      ['/purchases/intakes/', page([{ id: 11, kg: '1250.000', received_at: '2026-11-26T10:20:00+01:00', amount: '1000.00', price_status: 'approved' }])],
      ['/purchases/oil-purchases/', page([{ id: 3, kg: '500.00', purchased_at: '2026-11-20T09:00:00+01:00', amount: '3250.00' }, { id: 4, kg: '10.00', amount: null }])],
    ])
    const onCreated = vi.fn()
    wrap(<NewEInvoiceFlyout user={office} onClose={vi.fn()} onCreated={onCreated} />)
    const flyout = screen.getByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-source-purchase'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    expect(await within(flyout).findByTestId('einvoice-new-intake-11')).toBeInTheDocument()
    expect(within(flyout).getByTestId('einvoice-new-oil-3')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('einvoice-new-oil-4')).toBeNull() // no amount yet
    expect(within(flyout).queryByTestId('einvoice-new-type')).toBeNull() // always a TD01
    await waitFor(() => expect(within(within(flyout).getByTestId('einvoice-new-series')).getByRole('option', { name: 'AF · Autofatture' })).toBeInTheDocument())
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    expect(await within(flyout).findByTestId('einvoice-new-error')).toHaveTextContent("Scegli almeno un'assunzione o un acquisto di olio.")
    fireEvent.click(within(flyout).getByTestId('einvoice-new-intake-11'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-oil-3'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(writes[0].body).toEqual({ source: 'purchase', intake_ids: [11], oil_purchase_ids: [3] })
  })

  it('invoices the bulk sales of a buyer with the type chosen, and translates the refusal of a TD24 without DDT', async () => {
    const SALE = { id: 8, destination: 'sale', delivered_at: '2026-11-26T09:00:00+01:00', taxable_amount: '32500.00', voided_at: null, delivery_note: null,
      lines: [{ tank_code: 'P1', kg: '5000.00' }] }
    const { writes } = server([
      [/^POST \/einvoices\/$/, [{ code: 'ddt_required', detail: 'x', sale_id: 8 }, 409]],
      ['/einvoices/series/', SERIES],
      ['/einvoices/candidates/', { customer_id: 7, customer_number: 'C0007', source: 'bulk_sale', limit: 200, results: [
        { sale_id: 8, einvoice_id: null, einvoice_status: null, einvoice_document_type: null, einvoice_number_text: null },
      ] }],
      ['/purchases/bulk-sales/', page([SALE, { ...SALE, id: 9, destination: 'own_site' }])],
    ])
    wrap(<NewEInvoiceFlyout user={office} onClose={vi.fn()} onCreated={vi.fn()} />)
    const flyout = screen.getByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-source-bulk_sale'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    expect(await within(flyout).findByTestId('einvoice-new-bulk-sale-8')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('einvoice-new-bulk-sale-9')).toBeNull() // a transfer is not invoiced
    fireEvent.click(within(flyout).getByTestId('einvoice-new-bulk-sale-8'))
    fireEvent.change(within(flyout).getByTestId('einvoice-new-type'), { target: { value: 'TD24' } })
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    expect(await within(flyout).findByTestId('einvoice-new-error')).toHaveTextContent('La fattura differita (TD24) richiede il DDT della vendita.')
    expect(writes[0].body).toEqual({ source: 'bulk_sale', document_type: 'TD24', sale_ids: [8] })
  })

  // the candidates of the source (GET /einvoices/candidates/?source=) mark what a live e-invoice bills
  it('marks the bulk sales already on a live e-invoice, which cannot be chosen, and opens that e-invoice', async () => {
    const SALE = { id: 8, destination: 'sale', delivered_at: '2026-11-26T09:00:00+01:00', taxable_amount: '32500.00', voided_at: null, delivery_note: null,
      lines: [{ tank_code: 'P1', kg: '5000.00' }] }
    const reads = []
    server([
      ['/einvoices/series/', SERIES],
      ['/einvoices/candidates/', { customer_id: 7, customer_number: 'C0007', source: 'bulk_sale', limit: 200, results: [
        { sale_id: 8, einvoice_id: 55, einvoice_status: 'generated', einvoice_document_type: 'TD01', einvoice_number_text: 'A/12' },
        { sale_id: 10, einvoice_id: 56, einvoice_status: 'draft', einvoice_document_type: 'TD24', einvoice_number_text: null },
        { sale_id: 11, einvoice_id: null, einvoice_status: null, einvoice_document_type: null, einvoice_number_text: null },
      ] }],
      ['/purchases/bulk-sales/', page([SALE, { ...SALE, id: 10 }, { ...SALE, id: 11 }])],
    ])
    const fetchMock = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn((url, init) => {
      reads.push(String(url).replace(/^.*\/api\/v1/, ''))
      return fetchMock(url, init)
    }))
    const onOpen = vi.fn()
    wrap(<NewEInvoiceFlyout user={office} onClose={vi.fn()} onCreated={vi.fn()} onOpen={onOpen} />)
    const flyout = screen.getByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-source-bulk_sale'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    expect(await within(flyout).findByTestId('einvoice-new-bulk-sale-8-billed')).toHaveTextContent('A/12')
    expect(reads).toContain('/einvoices/candidates/?customer_id=7&source=bulk_sale')
    expect(within(flyout).getByTestId('einvoice-new-bulk-sale-8')).toBeDisabled()
    expect(within(flyout).getByTestId('einvoice-new-bulk-sale-10')).toBeDisabled()
    expect(within(flyout).getByTestId('einvoice-new-bulk-sale-10-billed')).toBeInTheDocument() // a draft bills it too
    expect(within(flyout).getByTestId('einvoice-new-bulk-sale-11')).not.toBeDisabled()
    expect(within(flyout).queryByTestId('einvoice-new-bulk-sale-11-billed')).toBeNull()
    fireEvent.click(within(flyout).getByTestId('einvoice-new-bulk-sale-8-open'))
    expect(onOpen).toHaveBeenCalledWith(55)
  })

  it('marks the intakes and oil purchases already self-invoiced, by their own ids', async () => {
    const { writes } = server([
      [/^POST \/einvoices\/$/, [{ id: 71, status: 'draft' }, 201]],
      ['/einvoices/series/', SERIES],
      ['/einvoices/candidates/', { customer_id: 7, customer_number: 'C0007', source: 'purchase', limit: 200, results: [
        { intake_id: 11, einvoice_id: 60, einvoice_status: 'sent', einvoice_document_type: 'TD01', einvoice_number_text: 'AF/3' },
        { oil_purchase_id: 11, einvoice_id: null, einvoice_status: null },
        { intake_id: 12, einvoice_id: null },
      ] }],
      ['/purchases/intakes/', page([
        { id: 11, kg: '1250.000', received_at: '2026-11-26T10:20:00+01:00', amount: '1000.00', price_status: 'approved' },
        { id: 12, kg: '800.000', received_at: '2026-11-26T11:20:00+01:00', amount: '640.00', price_status: 'approved' },
      ])],
      ['/purchases/oil-purchases/', page([{ id: 11, kg: '500.00', purchased_at: '2026-11-20T09:00:00+01:00', amount: '3250.00' }])],
    ])
    const onCreated = vi.fn()
    wrap(<NewEInvoiceFlyout user={office} onClose={vi.fn()} onCreated={onCreated} />)
    const flyout = screen.getByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-source-purchase'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    expect(await within(flyout).findByTestId('einvoice-new-intake-11-billed')).toHaveTextContent('AF/3')
    expect(within(flyout).getByTestId('einvoice-new-intake-11')).toBeDisabled()
    // the same id of an oil purchase is another row: free
    expect(within(flyout).getByTestId('einvoice-new-oil-11')).not.toBeDisabled()
    expect(within(flyout).queryByTestId('einvoice-new-oil-11-billed')).toBeNull()
    expect(within(flyout).queryByTestId('einvoice-new-intake-11-open')).toBeNull() // no onOpen: no link
    fireEvent.click(within(flyout).getByTestId('einvoice-new-intake-12'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-oil-11'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-save'))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(writes[0].body).toEqual({ source: 'purchase', intake_ids: [12], oil_purchase_ids: [11] })
  })

  it('says when the candidates cannot be read, never "nothing to bill"', async () => {
    server([
      ['/einvoices/series/', SERIES],
      ['/einvoices/candidates/', [{ detail: 'Errore interno.' }, 500]],
      ['/purchases/bulk-sales/', page([])],
    ])
    wrap(<NewEInvoiceFlyout user={office} onClose={vi.fn()} onCreated={vi.fn()} />)
    const flyout = screen.getByTestId('einvoice-new')
    fireEvent.click(within(flyout).getByTestId('einvoice-new-source-bulk_sale'))
    fireEvent.click(within(flyout).getByTestId('einvoice-new-customer'))
    expect(await within(flyout).findByTestId('einvoice-new-candidates-error')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('einvoice-new-candidates-empty')).toBeNull()
  })
})

describe('the SIAN olive stock check', () => {
  it('has its label and says the olives available and required', () => {
    expect(checkLabel(t, 'olive_stock_non_negative')).toBe('Giacenza di olive non negativa')
    expect(checkDetail(t, { code: 'olive_stock_non_negative', available_kg: '0.00', required_kg: '2000.00', day: '2026-11-26' }))
      .toMatch(/^Olive disponibili 0 kg, richieste 2\.?000 kg \(il 2026-11-26\)\.$/)
  })
})
