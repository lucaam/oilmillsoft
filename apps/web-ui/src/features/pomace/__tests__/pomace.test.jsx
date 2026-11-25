import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

import ByProductsPage from '../../../pages/ByProductsPage'
import PomaceTab from '../PomaceTab'
import VegetationWaterTab from '../VegetationWaterTab'
import SpreadingTab from '../SpreadingTab'
import SpreadingPolicyPanel from '../SpreadingPolicyPanel'
import PomacePolicyPanel from '../PomacePolicyPanel'

// G0 placeholders of WG-S (parere-ondata-g.md §0, §2; the orchestrator's decision: pomace,
// vegetation water and spreading are tabs of the by-products page, next to the pit). The tabs
// show their placeholder and call no API; the policy panels render nothing until WG-S.
const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const office = { role: 'office', policy_roles: { stock_adjustment_roles: 'admins' } }
const pit = (fields = {}) => ({
  id: 3, code: 'NOC20', name: 'Nocciolino sacco 20 kg', kind: 'nocciolino', unit_weight_kg: '20.000', is_active: true,
  classification: 'by_product', classification_note: '', classified_by: null, classified_at: null,
  stock_units: 50, stock_kg: '1000.00', in_use: true, ...fields,
})
const SLOTS = [
  ['pomace', 'Sansa', 'pomace-placeholder'],
  ['vegetation_water', 'Acque di vegetazione', 'vegwater-placeholder'],
  ['spreading', 'Spandimento', 'spreading-placeholder'],
]

function Address() {
  return <output data-test-subj="address">{useLocation().search}</output>
}

// the page with a fetch that answers the pit's articles (or fails them) and records every request
function renderPage({ url = '/byproducts', articles = [pit()], status = 200 } = {}) {
  const fetchMock = vi.fn(async (input, init = {}) => {
    const path = String(input).replace(/^.*\/api\/v1/, '').split('?')[0]
    if ((init.method ?? 'GET') === 'GET' && path === '/byproducts/') return status < 400 ? json(articles) : json({ detail: 'boom' }, status)
    return json({ results: [], count: 0, next: null })
  })
  vi.stubGlobal('fetch', fetchMock)
  render(
    <EuiProvider colorMode="light">
      <MemoryRouter initialEntries={[url]}>
        <ByProductsPage user={office} />
        <Address />
      </MemoryRouter>
    </EuiProvider>,
  )
  return () => fetchMock.mock.calls.map(([input, init = {}]) => `${init.method ?? 'GET'} ${String(input).replace(/^.*\/api\/v1/, '').split('?')[0]}`)
}

describe('WG-S slots (G0)', () => {
  it.each([
    ['PomaceTab', PomaceTab, ...SLOTS[0].slice(1)],
    ['VegetationWaterTab', VegetationWaterTab, ...SLOTS[1].slice(1)],
    ['SpreadingTab', SpreadingTab, ...SLOTS[2].slice(1)],
  ])('%s shows its title and calls no API', (name, Tab, title, subj) => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<EuiProvider colorMode="light"><Tab user={office} /></EuiProvider>)
    expect(within(screen.getByTestId(subj)).getByRole('heading', { name: title })).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['superuser', 'admin', 'office'])('the spreading and pomace policies render nothing for the %s, and call no API', (role) => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const onSaved = vi.fn()
    const { container } = render(
      <EuiProvider colorMode="light">
        <SpreadingPolicyPanel user={{ role }} onSaved={onSaved} />
        <PomacePolicyPanel user={{ role }} onSaved={onSaved} />
      </EuiProvider>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(onSaved).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('ByProductsPage with the WG-S tabs (G0)', { timeout: 20_000 }, () => {
  it('puts the three tabs after the pit\'s, with their names', async () => {
    renderPage()
    await screen.findByTestId('byprod-stock-NOC20')
    const tabs = [...document.querySelectorAll('[data-test-subj^="byprod-tab-"]')]
    expect(tabs.map((tab) => tab.getAttribute('data-test-subj').replace('byprod-tab-', '')))
      .toEqual(['stock', 'sales', 'products', 'report', 'pomace', 'vegetation_water', 'spreading'])
    expect(tabs.slice(4).map((tab) => tab.textContent)).toEqual(['Sansa', 'Acque di vegetazione', 'Spandimento'])
  })

  it.each(SLOTS)('opens %s from the tabs, in the address, in place of the pit', async (id, title, subj) => {
    renderPage()
    await screen.findByTestId('byprod-stock-NOC20')
    fireEvent.click(screen.getByTestId(`byprod-tab-${id}`))
    expect(within(await screen.findByTestId(subj)).getByRole('heading', { name: title })).toBeInTheDocument()
    expect(screen.getByTestId(`byprod-tab-${id}`)).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('address')).toHaveTextContent(`tab=${id}`)
    expect(screen.queryByTestId('byprod-stock-NOC20')).toBeNull()
  })

  it.each(SLOTS)('%s opened from its address adds no request to the page\'s own read of the articles', async (id, title, subj) => {
    const requests = renderPage({ url: `/byproducts?tab=${id}` })
    expect(within(screen.getByTestId(subj)).getByRole('heading', { name: title })).toBeInTheDocument()
    await waitFor(() => expect(requests()).toEqual(['GET /byproducts/']))
    // the other WG-S tabs neither
    for (const [other] of SLOTS) fireEvent.click(screen.getByTestId(`byprod-tab-${other}`))
    expect(requests()).toEqual(['GET /byproducts/'])
  })

  it('a tab of WG-S never waits for the pit, nor shows the pit\'s error or warning', async () => {
    renderPage({ url: '/byproducts?tab=pomace', status: 500 })
    expect(screen.getByTestId('pomace-placeholder')).toBeInTheDocument()
    expect(screen.queryByTestId('byprod-loading')).toBeNull()
    // the pit's read failed: its error belongs to its tabs only
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    expect(screen.queryByTestId('byprod-load-error')).toBeNull()
    fireEvent.click(screen.getByTestId('byprod-tab-stock'))
    expect(await screen.findByTestId('byprod-load-error')).toBeInTheDocument()
  })

  it('keeps the unverified article\'s callout on the pit\'s tabs', async () => {
    renderPage({ articles: [pit({ classification: 'unverified' })] })
    expect(await screen.findByTestId('byprod-unverified-callout')).toHaveTextContent('NOC20')
    fireEvent.click(screen.getByTestId('byprod-tab-spreading'))
    expect(await screen.findByTestId('spreading-placeholder')).toBeInTheDocument()
    expect(screen.queryByTestId('byprod-unverified-callout')).toBeNull()
    fireEvent.click(screen.getByTestId('byprod-tab-sales'))
    expect(await screen.findByTestId('byprod-unverified-callout')).toBeInTheDocument()
  })
})
