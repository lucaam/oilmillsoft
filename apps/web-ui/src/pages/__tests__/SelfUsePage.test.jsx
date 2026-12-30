import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import SelfUsePage from '../SelfUsePage'
import { renderUi } from '../../test/renderUi'

vi.mock('../../features/compliance/CustomerCompliancePanel', () => ({
  default: ({ customer }) => <div data-test-subj="compliance-panel-stub">{customer.customer_number}</div>,
  customerComplianceTab: () => null,
}))

const respond = (data, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }))
const row = (id, number, status, extra = {}) => ({
  customer_id: id, customer_number: number, display_name: `Cliente ${number}`, group_size: 1, oil_destination: 'self_use',
  fascicolo_status: 'absent', fascicolo_checked_on: null, fascicolo_ok: false, loaded_kg: '300.00', external_kg: '0.00',
  forecast_kg: '90.00', total_kg: '390.00', threshold_kg: '350.00', residual_kg: '-40.00', status, codes: [], ...extra,
})
const page = (results) => ({
  count: results.length, next: null, previous: null, results,
  campaign: { id: 3, label: '2026/27', is_current: true }, campaigns: [{ id: 3, label: '2026/27', is_current: true }, { id: 2, label: '2025/26', is_current: false }],
  threshold_kg: '350.00', legal_threshold_kg: '350.00', prewarning_kg: '280.00', monthly_reg_max_kg: '700.00', stats: { red: 1, yellow: 0, green: 1 },
})

describe('SelfUsePage', () => {
  it('lists the customers, filters on the server and opens a customer', async () => {
    const calls = []
    vi.stubGlobal('fetch', vi.fn((url) => {
      calls.push(String(url))
      if (String(url).includes('status=red')) return respond(page([row(9, 'F2ADM101', 'red', { group_size: 2 })]))
      return respond(page([row(9, 'F2ADM101', 'red', { group_size: 2 }), row(10, 'F2ADM103', 'green', { fascicolo_ok: true, total_kg: '100.00' })]))
    }))
    renderUi(<SelfUsePage user={{ role: 'office' }} />)
    expect(await screen.findByTestId('selfuse-status-9')).toHaveTextContent('Fascicolo richiesto')
    expect(screen.getByTestId('selfuse-status-10')).toHaveTextContent('Fascicolo presente')
    expect(screen.getByTestId('selfuse-same-cuaa-9')).toBeInTheDocument()
    expect(screen.getByTestId('selfuse-stats-red')).toHaveTextContent('1')
    expect(calls[0]).toContain('/compliance/self-use/?page_size=5000')

    fireEvent.click(screen.getByTestId('selfuse-filter-status-red'))
    await waitFor(() => expect(calls.some((call) => call.includes('status=red'))).toBe(true))
    await waitFor(() => expect(screen.queryByTestId('selfuse-row-10')).toBeNull())

    fireEvent.click(within(screen.getByTestId('selfuse-row-9')).getByTestId('selfuse-open-customer'))
    expect(await screen.findByTestId('selfuse-customer-flyout')).toHaveTextContent('F2ADM101')
  })

  it('heads the columns with short words, so the numbers\' headers do not wrap into lines', async () => {
    vi.stubGlobal('fetch', vi.fn(() => respond(page([row(9, 'F2ADM101', 'red')]))))
    renderUi(<SelfUsePage user={{ role: 'office' }} />)
    await screen.findByTestId('selfuse-status-9')
    const headers = screen.getAllByRole('columnheader').map((cell) => cell.textContent.trim()).filter(Boolean)
    expect(headers).toEqual(expect.arrayContaining(['Caricato qui', 'Previsione', 'Totale']))
    expect(headers.every((text) => text.length <= 14)).toBe(true)
    // the fascicolo's own column is hidden by default: the state names it where it matters
    expect(headers).not.toContain('Fascicolo')
  })

  it('downloads the CSV of the server with the current filters', async () => {
    const calls = []
    vi.stubGlobal('fetch', vi.fn((url) => {
      calls.push(String(url))
      if (String(url).includes('export.csv')) {
        return Promise.resolve(new Response('Numero cliente;Cliente', { status: 200, headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="autoconsumo-2026-27.csv"' } }))
      }
      return respond(page([row(9, 'F2ADM101', 'red')]))
    }))
    URL.createObjectURL = vi.fn(() => 'blob:csv')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    renderUi(<SelfUsePage user={{ role: 'office' }} />)
    await screen.findByTestId('selfuse-row-9')
    fireEvent.change(screen.getByTestId('selfuse-filter-fascicolo'), { target: { value: 'absent' } })
    await waitFor(() => expect(calls.some((call) => call.includes('fascicolo=absent'))).toBe(true))
    fireEvent.click(screen.getByTestId('selfuse-export'))
    await waitFor(() => expect(click).toHaveBeenCalled())
    expect(calls.find((call) => call.includes('export.csv'))).toContain('/compliance/self-use/export.csv?fascicolo=absent')
  })
})

describe('SelfUsePage: what fails', () => {
  it('tells a failed read from "no customer", and reloads with "Riprova"', async () => {
    let fail = true
    vi.stubGlobal('fetch', vi.fn(() => (fail ? respond({ detail: 'Servizio non disponibile' }, 503) : respond(page([])))))
    renderUi(<SelfUsePage user={{ role: 'office' }} />)
    expect(await screen.findByText('Servizio non disponibile')).toBeInTheDocument()
    expect(screen.queryByText('Nessun cliente per questi filtri.')).toBeNull()
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Riprova' }))
    expect(await screen.findByText('Nessun cliente per questi filtri.')).toBeInTheDocument()
    expect(screen.queryByText('Servizio non disponibile')).toBeNull()
  })

  it('says when the export failed', async () => {
    vi.stubGlobal('fetch', vi.fn((url) => (String(url).includes('export.csv') ? respond({ detail: 'Errore interno' }, 500) : respond(page([row(9, 'F2ADM101', 'red')])))))
    renderUi(<SelfUsePage user={{ role: 'office' }} />)
    await screen.findByTestId('selfuse-row-9')
    fireEvent.click(screen.getByTestId('selfuse-export'))
    expect(await screen.findByTestId('selfuse-export-error')).toHaveTextContent('Errore interno')
    expect(screen.getByTestId('selfuse-row-9')).toBeInTheDocument()
  })

  it('changes the campaign on the server and shows the counts of each status', async () => {
    const calls = []
    vi.stubGlobal('fetch', vi.fn((url) => {
      calls.push(String(url))
      return respond(page([row(9, 'F2ADM101', 'red')]))
    }))
    renderUi(<SelfUsePage user={{ role: 'office' }} />)
    await screen.findByTestId('selfuse-row-9')
    expect(screen.getByTestId('selfuse-stats-red')).toHaveTextContent('1')
    expect(screen.getByTestId('selfuse-stats-green')).toHaveTextContent('1')
    expect(screen.getByTestId('selfuse-filter-status-red')).toHaveTextContent('1')
    fireEvent.change(screen.getByTestId('selfuse-filter-destination'), { target: { value: 'sale_own' } })
    await waitFor(() => expect(calls.at(-1)).toContain('destination=sale_own'))
  })
})
