import { fireEvent, render, screen, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import { CAPABILITIES, ROUTES, can, canAccess, landingPathFor } from '../routes'
import * as capabilities from '../capabilities'
import itLocale from '../locales/it/translation.json'
import enLocale from '../locales/en/translation.json'

// the panels of the administrative rules toast through the provider (CreditsPolicyPanel)
vi.mock('../notifications/NotificationProvider', async (importOriginal) => ({
  ...(await importOriginal()),
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

const route = (id) => ROUTES.find((item) => item.id === id)
const ROLES = ['superuser', 'admin', 'office', 'tablet', 'forklift', 'viewer']
const as = (role) => ({ role, username: `e2e.${role}` })
const allowed = (id) => ROLES.filter((role) => canAccess(route(id), role))

describe('routes.canAccess', () => {
  it('allows a route only to the listed roles', () => {
    expect(canAccess(route('users'), 'admin')).toBe(true)
    expect(canAccess(route('users'), 'office')).toBe(false)
    expect(canAccess(undefined, 'superuser')).toBe(false)
  })

  it('shows the debug route only when the backend enables the debug endpoints', () => {
    expect(canAccess(route('debug'), 'superuser', { debug_endpoints_enabled: true })).toBe(true)
    expect(canAccess(route('debug'), 'superuser', { debug_endpoints_enabled: false })).toBe(false)
    expect(canAccess(route('debug'), 'superuser')).toBe(false)
    expect(canAccess(route('debug'), 'admin', { debug_endpoints_enabled: true })).toBe(false)
  })

  it('sends each role to its landing page', () => {
    expect(landingPathFor('tablet')).toBe('/queue')
    expect(landingPathFor('forklift')).toBe('/tablet_customers')
    expect(landingPathFor('office')).toBe('/dashboard')
  })

  it('opens the price list to the office and the notice templates to administrators only', () => {
    expect(route('price_list').path).toBe('/price_list')
    expect(route('notification_templates').path).toBe('/notification_templates')
    expect(allowed('price_list')).toEqual(['superuser', 'admin', 'office'])
    expect(allowed('notification_templates')).toEqual(['superuser', 'admin'])
  })

  it('opens the credits to the office, never to the tablet, the forklift or the viewer', () => {
    expect(route('credits').path).toBe('/credits')
    expect(allowed('credits')).toEqual(['superuser', 'admin', 'office'])
  })

  // amministrazione-sian-pacchetti.md §2 E0
  it('opens self-use and reconciliation to the staff, the administrative rules to administrators', () => {
    expect(route('self_use').path).toBe('/self_use')
    expect(route('reconciliation').path).toBe('/reconciliation')
    expect(route('admin_policies').path).toBe('/admin_policies')
    expect(allowed('self_use')).toEqual(['superuser', 'admin', 'office'])
    expect(allowed('reconciliation')).toEqual(['superuser', 'admin', 'office'])
    expect(allowed('admin_policies')).toEqual(['superuser', 'admin'])
  })

  // amministrazione-sian-pacchetti.md §2 F0
  it('opens bottling, the SIAN registry and the by-products to the staff only', () => {
    expect(route('bottling').path).toBe('/bottling')
    expect(route('sian_registry').path).toBe('/sian_registry')
    expect(route('byproducts').path).toBe('/byproducts')
    for (const id of ['bottling', 'sian_registry', 'byproducts']) {
      expect(allowed(id), id).toEqual(['superuser', 'admin', 'office'])
      expect(route(id).fullscreen, id).toBeFalsy()
      expect(route(id).requires, id).toBeUndefined()
    }
  })

  it('has a menu label in Italian and English for every route', () => {
    for (const { id } of ROUTES) {
      expect(typeof itLocale.nav[id], `it nav.${id}`).toBe('string')
      expect(typeof enLocale.nav[id], `en nav.${id}`).toBe('string')
    }
    expect(itLocale.nav.self_use).toBe('Autoconsumo')
    expect(itLocale.nav.reconciliation).toBe('Riconciliazione')
    expect(itLocale.nav.admin_policies).toBe('Regole amministrative')
    expect(itLocale.nav.bottling).toBe('Confezionamento')
    expect(itLocale.nav.sian_registry).toBe('Registro SIAN')
    expect(itLocale.nav.byproducts).toBe('Sottoprodotti')
  })
})

describe('routes and capabilities', () => {
  it('re-exports the can() and CAPABILITIES of src/capabilities.js (covered by capabilities.test.js)', () => {
    // pages and features import them from there: importing routes.jsx would be a cycle
    // (routes -> pages -> features -> routes) where a module-level use breaks the startup
    expect(can).toBe(capabilities.can)
    expect(CAPABILITIES).toBe(capabilities.CAPABILITIES)
    expect(can(as('office'), 'credits.read')).toBe(true)
  })
})

// Wave F placeholders (amministrazione-sian-pacchetti.md §2 F0): ADM-3, ADM-4 and ADM-6 fill
// them in; until then a page shows its title and calls no API. ADM-3 filled bottling in (its
// page: features/bottling/__tests__/bottlingPage.test.jsx) and ADM-6 the by-products
// (features/byproducts/__tests__).
describe('wave F placeholder pages', () => {
  it.each([
    ['sian_registry', 'Registro SIAN', 'sian-placeholder'],
  ])('%s shows its title and calls no API', (id, title, testSubj) => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { Component } = route(id)
    render(<EuiProvider colorMode="light"><Component user={as('office')} refreshUser={vi.fn()} /></EuiProvider>)
    expect(within(screen.getByTestId(testSubj)).getByRole('heading', { name: title })).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

// The administrative rules with the real panels of the wave E packages (their own behaviour is
// covered by the feature tests): every tab reads its section of AdminPolicy, the compliance tab
// also the legal thresholds. The route is for ADMINS only; inside, a new version of a legal
// threshold is for the superuser only (thresholds.write), every policy is editable by both
// (compliance.policy, stock.admin, credits.policy, ADMINS for the notifications). The wave F
// section bottling (ADM-3) reads its policy; sian holds the F0 placeholder until ADM-4.
describe('AdminPoliciesPage (amministrazione-sian-pacchetti.md §1.3)', { timeout: 20_000 }, () => {
  const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
  const ANSWERS = {
    '/admin-policy/compliance/': {
      self_use_cap_kg: null, self_use_prewarning_ratio: '0.80', self_use_policy: 'confirm', forecast_yield_mode: 'history',
      forecast_yield_percent: null, forecast_yield_fallback_percent: '20.00', oil_correction_roles: 'admins',
      oil_correction_four_eyes_percent: '2.00', oil_edit_lock: 'delivery', legal_threshold_kg: '350.00', threshold_kg: '350.00',
      mill_history_yield_percent: null, mill_history_batches: 0, campaigns: [{ id: 3, label: '2026/27', is_current: true, forecast_yield_percent: null }],
    },
    '/regulatory-thresholds/': {
      results: [{
        id: 1, code: 'FASCICOLO_SELF_USE_MAX', value: '350', unit: 'KG', period: 'campaign', valid_from: '2016-08-25', valid_to: null,
        source_title: 'L. 9/2013', source_url: 'https://www.normattiva.it/', notes: '', in_force: true, editable_value: false,
      }],
    },
    '/admin-policy/stock/': {
      default_milling_destination: 't0a', multi_owner_tank_policy: 'warn', stock_adjustment_roles: 'admins', molenda_tank_required: false,
      updated_at: null, updated_by: null,
    },
    '/admin-policy/credits/': {
      payment_terms_b2b_days: 30, payment_terms_private_days: 0, member_due_rule: 'campaign_end', member_payment_terms_days: null,
      pickup_open_balance_policy: 'warn', cash_split_window_days: 7, payment_document_policy: 'require', reconciliation_close_roles: 'admins',
      reconciliation_item_policies: { PAYMENT_WITHOUT_DOCUMENT: 'warn' }, reconciliation_reminder_days: 3, document_unmatched_grace_days: 7,
      item_codes: ['PAYMENT_WITHOUT_DOCUMENT'], updated_at: null,
    },
    '/admin-policy/notifications/': {
      reminder_min_interval_days: 7, reminder_requires_consent: false, push_staff_events: false, staff_digest_enabled: true,
      updated_at: null, updated_by_username: null,
    },
    '/admin-policy/byproducts/': { byproduct_unverified_sale: 'confirm', updated_at: null, updated_by_username: null },
    '/admin-policy/bottling/': {
      lot_format: 'L{yy}-{nnnn}', packaged_max_liters: '5.00', packaged_max_liters_catering: '25.00', bottling_density_min: '0.9000',
      bottling_density_max: '0.9300', bottling_autoclose: true, bottling_default_labelled: true, updated_at: null, updated_by: null,
      next_lot: { year: 2026, number: 7, code: 'L26-0007' },
    },
  }
  // the API path of a request, without the base and the query
  const pathOf = (url) => new URL(String(url), 'http://test').pathname.replace(/^\/api\/v1/, '')

  function renderPolicies(role) {
    const fetchMock = vi.fn(async (url, init = {}) => {
      const body = (init.method ?? 'GET') === 'GET' ? ANSWERS[pathOf(url)] : undefined
      return body ? json(body) : json({ detail: 'unexpected' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)
    const { Component } = route('admin_policies')
    render(<EuiProvider colorMode="light"><Component user={as(role)} refreshUser={vi.fn()} /></EuiProvider>)
    return () => fetchMock.mock.calls.map(([url, init = {}]) => `${init.method ?? 'GET'} ${pathOf(url)}`)
  }
  const open = (id) => {
    fireEvent.click(screen.getByTestId(`admin-policies-tab-${id}`))
    expect(screen.getByTestId(`admin-policies-tab-${id}`)).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByTestId('admin-policies-panel-compliance')).toBeNull()
    return screen.getByTestId(`admin-policies-panel-${id}`)
  }

  it('is reachable by the administrators only', () => {
    expect(allowed('admin_policies')).toEqual(['superuser', 'admin'])
  })

  it.each(['admin', 'superuser'])('shows the %s a tab per section, each loading the panel of its package', async (role) => {
    const requests = renderPolicies(role)
    expect(screen.getByRole('heading', { name: 'Regole amministrative' })).toBeInTheDocument()
    const tabs = ['compliance', 'stock', 'credits', 'notifications', 'bottling', 'sian', 'byproducts']
    expect(tabs.map((id) => screen.getByTestId(`admin-policies-tab-${id}`).textContent))
      .toEqual(['Conformità', 'Giacenze', 'Crediti e incassi', 'Notifiche', 'Confezionamento', 'Registro SIAN', 'Sottoprodotti'])

    // compliance (ADM-1), open first: the policy, editable, then the legal thresholds
    expect(screen.getByTestId('admin-policies-tab-compliance')).toHaveAttribute('aria-selected', 'true')
    const compliance = screen.getByTestId('admin-policies-panel-compliance')
    expect(await within(compliance).findByTestId('policy-compliance-panel')).toBeInTheDocument()
    expect(within(compliance).getByTestId('policy-selfuse-cap')).not.toBeDisabled()
    expect(within(compliance).getByTestId('policy-compliance-save')).toBeInTheDocument()
    expect(await within(compliance).findByTestId('thresholds-row-FASCICOLO_SELF_USE_MAX')).toHaveTextContent('350 KG')
    // a new version of a legal threshold: the ADMINS (domain review A12)
    expect(within(compliance).queryByTestId('thresholds-new') !== null).toBe(['superuser', 'admin'].includes(role))

    // stock (F6+ADM-2)
    const stock = open('stock')
    expect(await within(stock).findByTestId('policy-stock-save')).toBeInTheDocument()
    expect(within(stock).getByTestId('policy-stock-multi-owner')).toHaveValue('warn')
    expect(within(stock).getByTestId('policy-stock-multi-owner')).not.toBeDisabled()
    expect(within(stock).queryByTestId('policy-stock-readonly')).toBeNull()

    // credits (WP-PAG+ADM-5)
    const credits = open('credits')
    expect(await within(credits).findByTestId('policy-credits-save')).toBeInTheDocument()
    expect(within(credits).getByTestId('policy-recon-item-PAYMENT_WITHOUT_DOCUMENT')).toHaveValue('warn')
    expect(within(credits).getByTestId('policy-recon-item-PAYMENT_WITHOUT_DOCUMENT')).not.toBeDisabled()

    // notifications (WP-NOT)
    const notifications = open('notifications')
    expect(await within(notifications).findByTestId('policy-notify-interval')).toHaveValue(7)
    expect(within(notifications).getByTestId('policy-notify-interval')).not.toBeDisabled()
    expect(within(notifications).getByTestId('policy-notify-save')).toBeInTheDocument()
    expect(within(notifications).queryByTestId('policy-notify-read-only')).toBeNull()

    // bottling (ADM-3): the lot format with the preview of the next lot, editable
    const bottling = open('bottling')
    expect(await within(bottling).findByTestId('policy-bottling-lot-format')).toHaveValue('L{yy}-{nnnn}')
    expect(within(bottling).getByTestId('policy-bottling-next-lot')).toHaveTextContent('L26-0007')
    expect(within(bottling).getByTestId('policy-bottling-save')).toBeInTheDocument()
    // sian (ADM-4): its tab opens its panel
    expect(open('sian')).toBeInTheDocument()

    // by-products (ADM-6): the sale of an article not verified, editable by the ADMINS
    const byproducts = open('byproducts')
    expect(await within(byproducts).findByTestId('policy-byprod-unverified-confirm')).toBeInTheDocument()
    expect(within(byproducts).getByLabelText('Conferma dell\'ufficio')).toBeChecked()
    expect(within(byproducts).getByTestId('policy-byprod-save')).toBeInTheDocument()

    // every panel read its own section, and nothing was written
    expect(new Set(requests())).toEqual(new Set([
      'GET /admin-policy/compliance/', 'GET /regulatory-thresholds/', 'GET /admin-policy/stock/', 'GET /admin-policy/credits/',
      'GET /admin-policy/notifications/', 'GET /admin-policy/byproducts/', 'GET /admin-policy/bottling/',
    ]))
  })
})
