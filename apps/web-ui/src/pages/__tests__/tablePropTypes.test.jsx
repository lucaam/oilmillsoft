import { render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DataTable from '../../ui/DataTable/DataTable'
import { ConnectivityProvider } from '../../offline/ConnectivityProvider'

// The dev console showed React's prop-type warnings for two lists (not crashes, but noise that
// hides real errors): WeighingsPage "Invalid prop `columns[8]`" (two row actions named icons
// that EUI 120 does not have, `currency` and `exit`, drawn as a broken <img>) and SelfUsePage
// "Invalid prop `columns[9]`" (a computed column with `sortable: false`, EUI takes only a
// function there) plus "Invalid prop `sorting`" (`{ sort: undefined }` while nothing is sorted).
// React logs a given warning once per module instance: this file renders each list once, first,
// and every test asserts that nothing at all reached console.error.
vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn(), focusTarget: null, clearFocusTarget: vi.fn() }),
}))
vi.mock('../../features/compliance/CustomerCompliancePanel', () => ({
  default: () => null,
  customerComplianceTab: () => null,
}))

import WeighingsPage from '../WeighingsPage'
import SelfUsePage from '../SelfUsePage'

const answer = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => data })
let errors

beforeEach(() => {
  errors = vi.spyOn(console, 'error')
})
afterEach(() => {
  errors.mockRestore()
})
// the first argument is React's format string ("Warning: Failed %s type: %s%s"), the rest its values
const logged = () => errors.mock.calls.map((args) => args.map(String).join(' '))

describe('lists without prop-type warnings', { timeout: 30_000 }, () => {
  it('DataTable: a computed column that says sortable: false, and no initial sort', async () => {
    const rows = [{ id: 1, name: 'Rossi' }, { id: 2, name: 'Bianchi' }]
    render(
      <EuiProvider colorMode="light">
        <DataTable
          items={rows}
          columns={[
            { field: 'name', name: 'Nome' },
            { id: 'badge', name: 'Codici', sortable: false, render: (row) => <span data-test-subj={`badge-${row.id}`}>{row.name}</span> },
          ]}
          actions={[{ name: 'Apri', description: 'Apri la riga', type: 'icon', icon: 'inspect', onClick: vi.fn(), 'data-test-subj': 'row-open' }]}
          rowProps={(row) => ({ 'data-test-subj': `row-${row.id}` })}
        />
      </EuiProvider>,
    )
    expect(within(screen.getByTestId('row-2')).getByTestId('badge-2')).toHaveTextContent('Bianchi')
    // still the server's order: nothing is sorted
    expect(screen.getAllByTestId(/^row-\d$/).map((row) => row.getAttribute('data-test-subj'))).toEqual(['row-1', 'row-2'])
    expect(logged()).toEqual([])
  })

  it('WeighingsPage: the row actions of the office, with their icons', async () => {
    const office = { id: 2, username: 'e2e.office', role: 'office' }
    const weighing = {
      id: 10, version: 2, source: 'manual', source_ref: '', customer: { id: 41, customer_number: 'C0041', full_name: 'Cliente E2E 41' },
      occurred_at: '2026-11-13T09:30:00+01:00', gross_kg: '400.000', tare_kg: '16.500', net_kg: '383.500', box_count: 3,
      movement_type: 1, is_validated: false, applied_price_per_kg: '0.2000', queue_ticket_id: null,
    }
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const path = String(url).replace('/api/v1', '')
      if (path.startsWith('/weighings/?')) return answer({ count: 1, next: null, results: [weighing] })
      if (path === '/weighing-settings/') return answer({ box_tare_kg: '5.500', single_box_weight_limit_kg: '150.000' })
      return answer({ results: [], next: null })
    }))
    render(
      <EuiProvider colorMode="light">
        <MemoryRouter initialEntries={['/weighings']}>
          <ConnectivityProvider user={office}>
            <WeighingsPage user={office} />
          </ConnectivityProvider>
        </MemoryRouter>
      </EuiProvider>,
    )
    const row = await screen.findByTestId('weighing-row-10')
    expect(within(row).getByTestId('weighing-validate')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('data-table-loading')).toBeNull())
    expect(logged()).toEqual([])
  })

  it('SelfUsePage: the compliance codes column and no initial sort', async () => {
    const row = {
      customer_id: 9, customer_number: 'F2ADM101', display_name: 'Cliente F2ADM101', group_size: 1, oil_destination: 'self_use',
      fascicolo_status: 'absent', fascicolo_checked_on: null, fascicolo_ok: false, loaded_kg: '300.00', external_kg: '0.00',
      forecast_kg: '90.00', total_kg: '390.00', threshold_kg: '350.00', residual_kg: '-40.00', status: 'red', codes: [],
    }
    vi.stubGlobal('fetch', vi.fn(async () => answer({
      count: 1, next: null, previous: null, results: [row],
      campaign: { id: 3, label: '2026/27', is_current: true }, campaigns: [{ id: 3, label: '2026/27', is_current: true }],
      threshold_kg: '350.00', legal_threshold_kg: '350.00', prewarning_kg: '280.00', monthly_reg_max_kg: '700.00', stats: { red: 1, yellow: 0, green: 0 },
    })))
    render(<EuiProvider colorMode="light"><MemoryRouter><SelfUsePage user={{ role: 'office' }} /></MemoryRouter></EuiProvider>)
    expect(await screen.findByTestId('selfuse-status-9')).toHaveTextContent('Fascicolo richiesto')
    expect(screen.getByTestId('selfuse-stats-red')).toHaveTextContent('1')
    expect(logged()).toEqual([])
  })
})
