import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

configure({ asyncUtilTimeout: 10_000 })

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn(), focusTarget: null, clearFocusTarget: vi.fn() }),
}))

import { renderUi } from '../../test/renderUi'
import TabletCustomersViewPage, { rankCustomers } from '../TabletCustomersViewPage'

const customer = (id, number, name, extra = {}) => ({ id, customer_number: number, full_name: name, city: 'Bari', province: 'BA', ...extra })
const CUSTOMERS = [
  customer(10, 'C0010', 'Cliente E2E 10'),
  customer(2, 'C0002', 'Anna Maria De Luca', { mobile: '+393331112222' }),
  customer(51, 'C0051', 'Cliente E2E 51', { tax_code: 'RSSMRA80A01H501U', province: 'LE', city: 'Lecce' }),
]

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ results: CUSTOMERS, next: null }) })))
})

afterEach(() => {
  window.localStorage.clear()
})

function Where() {
  const location = useLocation()
  return <p data-test-subj="where">{`${location.pathname}${location.search}`}</p>
}

const renderPage = (role) => renderUi(
  <Routes>
    <Route path="/tablet_customers" element={<TabletCustomersViewPage user={{ role, username: `e2e.${role}` }} />} />
    <Route path="/weighings" element={<Where />} />
  </Routes>,
  { route: '/tablet_customers' },
)

describe('rankCustomers', () => {
  it('orders by code without words and by relevance with them', () => {
    expect(rankCustomers(CUSTOMERS, '').map((item) => item.customer_number)).toEqual(['C0002', 'C0010', 'C0051'])
    expect(rankCustomers(CUSTOMERS, 'c0051')[0].customer_number).toBe('C0051')
    expect(rankCustomers(CUSTOMERS, 'de luca').map((item) => item.customer_number)).toEqual(['C0002'])
    // the tablet and the forklift receive no tax code nor phone: they do not find a customer
    expect(rankCustomers(CUSTOMERS, 'RSSMRA80')).toEqual([])
    expect(rankCustomers(CUSTOMERS, '3331112222')).toEqual([])
    expect(rankCustomers(CUSTOMERS, 'lecce').map((item) => item.customer_number)).toEqual(['C0051'])
  })
})

describe('TabletCustomersViewPage', { timeout: 20_000 }, () => {
  it('opens the manual weighing with the customer set from "New weighing" (forklift)', async () => {
    renderPage('forklift')
    const row = await screen.findByTestId('tablet-customers-row-C0051')
    fireEvent.click(within(row).getByTestId('tablet-customers-new-weighing'))
    expect(await screen.findByTestId('where')).toHaveTextContent('/weighings?new=1&customer_id=51')
  })

  it('gives the tablet role no "New weighing" (it does not record weighings)', async () => {
    renderPage('tablet')
    await screen.findByTestId('tablet-customers-row-C0051')
    expect(screen.queryByTestId('tablet-customers-new-weighing')).toBeNull()
  })

  it('searches by relevance inside the list and never shows contacts or tax data', async () => {
    renderPage('forklift')
    await screen.findByTestId('tablet-customers-row-C0010')
    expect(screen.queryByText('+393331112222')).toBeNull()
    expect(screen.queryByText('RSSMRA80A01H501U')).toBeNull()
    fireEvent.change(screen.getByTestId('tablet-customers-search'), { target: { value: 'De Luca' } })
    await waitFor(() => expect(screen.queryByTestId('tablet-customers-row-C0010')).toBeNull())
    expect(screen.getByTestId('tablet-customers-row-C0002')).toBeInTheDocument()
  })

  it('shows a failed load as an error with a retry', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => ({ detail: 'Servizio non disponibile.' }) })))
    renderPage('forklift')
    expect(await screen.findByTestId('tablet-customers-error')).toHaveTextContent('Servizio non disponibile.')
    expect(screen.getByTestId('data-table-retry')).toBeInTheDocument()
  })

  it('says when there are no customers, never as an error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ results: [], next: null }) })))
    renderPage('forklift')
    expect(await screen.findByTestId('data-table-empty')).toHaveTextContent('Nessun cliente trovato.')
    expect(screen.queryByTestId('tablet-customers-error')).not.toBeInTheDocument()
  })
})
