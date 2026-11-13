import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import undoStore from '../../lib/undoStore'

configure({ asyncUtilTimeout: 10_000 })

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

import TanksPage, { tankLevel } from '../TanksPage'

const NORD = { id: 1, code: 'T001', name: 'Botte Nord', capacity_liters: '1200.00', current_liters: 41.25, fill_percentage: 3.4, status: 'in_use', material: '', location: '', notes: '' }
const SUD = { id: 2, code: 'T002', name: 'Botte Sud', capacity_liters: '900.00', current_liters: 0, fill_percentage: 0, status: 'available', material: '', location: '', notes: '' }
const MOVEMENTS = [
  { id: 31, storage_tank: NORD, movement_type: 'load', liters: '41.25', moved_at: '2026-11-13T07:00:00Z', notes: 'Carico seed' },
  { id: 32, storage_tank: SUD, movement_type: 'unload', liters: '5.00', moved_at: '2026-11-13T08:00:00Z', notes: 'Scarico' },
]

let createResponse
let fetchMock
beforeEach(() => {
  undoStore.setLastAction(null)
  createResponse = { ok: true, status: 201, json: async () => ({ id: 99, code: 'T099' }) }
  fetchMock = vi.fn(async (url, options = {}) => {
    if (options.method === 'POST') return createResponse
    if (String(url).includes('/storage-tanks/')) return { ok: true, status: 200, json: async () => ({ results: [NORD, SUD], next: null }) }
    return { ok: true, status: 200, json: async () => ({ results: MOVEMENTS, next: null }) }
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  undoStore.setLastAction(null)
  window.localStorage.clear()
})

const renderPage = () => render(
  <EuiProvider colorMode="light">
    <MemoryRouter initialEntries={['/tanks']}>
      <TanksPage />
    </MemoryRouter>
  </EuiProvider>,
)

describe('TanksPage', { timeout: 20_000 }, () => {
  it('filters the movements by type with the chips', async () => {
    renderPage()
    await screen.findByTestId('tanks-movement-row-32')
    expect(screen.getByTestId('tanks-movement-row-31')).toHaveTextContent('41,25 L')
    fireEvent.click(screen.getByTestId('data-table-chip-load'))
    await waitFor(() => expect(screen.queryByTestId('tanks-movement-row-32')).toBeNull())
    expect(screen.getByTestId('tanks-movement-row-31')).toBeInTheDocument()
  })

  it('reads the level the same with numbers or with decimal strings from the API', async () => {
    const asNumbers = tankLevel({ ...NORD, current_liters: 41.25, fill_percentage: 3.44 })
    const asStrings = tankLevel({ ...NORD, current_liters: '41.25', fill_percentage: '3.44' })
    expect(asNumbers).toEqual({ fill: 3.44, liters: 41.25, capacity: 1200 })
    expect(asStrings).toEqual(asNumbers)
    expect(tankLevel({ capacity_liters: '0.00', current_liters: null, fill_percentage: '130.0' })).toEqual({ fill: 100, liters: 0, capacity: 1 })
    // the page renders the strings without breaking
    fetchMock.mockImplementation(async (url) => (String(url).includes('/storage-tanks/')
      ? { ok: true, status: 200, json: async () => ({ results: [{ ...NORD, current_liters: '41.25', fill_percentage: '3.44' }], next: null }) }
      : { ok: true, status: 200, json: async () => ({ results: [], next: null }) }))
    renderPage()
    expect(await screen.findByTestId('tanks-card-T001')).not.toHaveTextContent('NaN')
  })

  it('registers the undo of a new tank only after the server created it', async () => {
    renderPage()
    await screen.findByTestId('tanks-card-T001')
    fireEvent.click(screen.getByTestId('tanks-new'))
    const flyout = await screen.findByTestId('tanks-form-flyout')
    fireEvent.change(within(flyout).getByTestId('tanks-form-code'), { target: { value: 'T099' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-name'), { target: { value: 'Botte E2E' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-capacity'), { target: { value: '500' } })
    fireEvent.click(screen.getByTestId('tanks-form-save'))

    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ type: 'tank_create', page: 'tanks', undo: { endpoint: '/storage-tanks/99/', method: 'DELETE' } }))
    const [, options] = fetchMock.mock.calls.find(([, call]) => call?.method === 'POST')
    expect(JSON.parse(options.body)).toMatchObject({ code: 'T099', capacity_liters: '500' })
  })

  it('registers no undo and keeps the form open when the server refuses', async () => {
    createResponse = { ok: false, status: 400, json: async () => ({ capacity_liters: ['Assicurati che questo valore sia maggiore di 0.'] }) }
    renderPage()
    await screen.findByTestId('tanks-card-T001')
    fireEvent.click(screen.getByTestId('tanks-new'))
    const flyout = await screen.findByTestId('tanks-form-flyout')
    fireEvent.change(within(flyout).getByTestId('tanks-form-code'), { target: { value: 'T001' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-name'), { target: { value: 'Doppia' } })
    fireEvent.change(within(flyout).getByTestId('tanks-form-capacity'), { target: { value: '500' } })
    fireEvent.click(screen.getByTestId('tanks-form-save'))

    expect(await within(flyout).findByText(/maggiore di 0/)).toBeInTheDocument()
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('shows a failed load as an error, not as "no tanks"', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 503, json: async () => null }))
    renderPage()
    expect(await screen.findByTestId('tanks-error')).toHaveTextContent('Impossibile caricare botti e movimenti. (HTTP 503)')
    expect(screen.queryByTestId('tanks-empty')).toBeNull()
    expect(screen.getByTestId('data-table-error')).toBeInTheDocument()
  })
})
