import { fireEvent, render, screen, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { CAPABILITIES, ROUTES, can, canAccess, landingPathFor } from '../routes'
import * as capabilities from '../capabilities'
import Navigation from '../components/Navigation'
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

  // parere-ondata-g.md §0 and the orchestrator's decisions: quality, e-invoices and HACCP have a
  // page each (pomace, vegetation water and spreading are tabs of the by-products page)
  it('opens quality, e-invoices and HACCP to the staff only, each in its place in the menu', () => {
    expect(route('quality').path).toBe('/quality')
    expect(route('einvoices').path).toBe('/einvoices')
    expect(route('haccp').path).toBe('/haccp')
    for (const id of ['quality', 'einvoices', 'haccp']) {
      expect(allowed(id), id).toEqual(['superuser', 'admin', 'office'])
      expect(route(id).fullscreen, id).toBeFalsy()
      expect(route(id).requires, id).toBeUndefined()
    }
    const ids = ROUTES.map((item) => item.id)
    const after = (id) => ids[ids.indexOf(id) + 1]
    expect(after('tanks')).toBe('quality')
    expect(after('byproducts')).toBe('haccp')
    expect(after('credits')).toBe('einvoices')
    expect(after('einvoices')).toBe('retail') // wave H: the counter, then the reconciliation
  })

  // parere-ondata-h.md §0 and the orchestrator's decisions: five pages of wave H (the plant one,
  // WH-I, is optional and has none yet), each next to the entry it relates to
  it('opens the five wave H pages to the staff and the bookings to the tablet too, each in its place in the menu', () => {
    const PAGES = { purchases: '/purchases', cooperative: '/cooperative', bookings: '/bookings', products: '/products', retail: '/retail' }
    for (const [id, path] of Object.entries(PAGES)) {
      expect(route(id).path, id).toBe(path)
      expect(allowed(id), id).toEqual(id === 'bookings' ? ['superuser', 'admin', 'office', 'tablet'] : ['superuser', 'admin', 'office'])
      expect(route(id).fullscreen, id).toBeFalsy()
      expect(route(id).requires, id).toBeUndefined()
    }
    expect(route('plant')).toBeUndefined()
    const ids = ROUTES.map((item) => item.id)
    const after = (id) => ids[ids.indexOf(id) + 1]
    // the own account and the members next to the customers
    expect(after('customers')).toBe('purchases')
    expect(after('purchases')).toBe('cooperative')
    expect(after('cooperative')).toBe('self_use')
    // the finished product after the bottling
    expect(after('bottling')).toBe('products')
    expect(after('products')).toBe('byproducts')
    // the bookings after the queue
    expect(after('queue')).toBe('bookings')
    expect(after('bookings')).toBe('audit')
    // the counter after the e-invoices
    expect(after('retail')).toBe('reconciliation')
  })

  it('shows the tablet the bookings only among the wave H pages, the forklift and the viewer none', () => {
    const WAVE_H = ['purchases', 'cooperative', 'bookings', 'products', 'retail']
    const menu = (role) => ROUTES.filter((item) => canAccess(item, role, as(role))).map((item) => item.id)
    const waveH = (role) => menu(role).filter((id) => WAVE_H.includes(id))
    for (const role of ['superuser', 'admin', 'office']) expect(waveH(role), role).toEqual(['purchases', 'cooperative', 'products', 'bookings', 'retail'])
    expect(waveH('tablet')).toEqual(['bookings'])
    expect(waveH('forklift')).toEqual([])
    expect(waveH('viewer')).toEqual([])
    expect(menu('tablet')).toEqual(['queue', 'bookings', 'tablet_customers', 'public_queue', 'settings'])
  })

  it.each([
    ['office', ['Acquisti', 'Soci', 'Prodotto finito', 'Prenotazioni', 'Banco']],
    ['tablet', ['Prenotazioni']],
    ['forklift', []],
    ['viewer', []],
  ])('draws the wave H entries of the %s in the menu', (role, labels) => {
    render(<EuiProvider colorMode="light"><MemoryRouter><Navigation currentPage="settings" user={as(role)} /></MemoryRouter></EuiProvider>)
    const names = screen.getAllByRole('link').map((link) => link.textContent)
    const waveH = ['Acquisti', 'Soci', 'Prenotazioni', 'Prodotto finito', 'Banco']
    expect(names.filter((name) => waveH.includes(name))).toEqual(labels)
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
    expect(itLocale.nav.quality).toBe('Qualità')
    expect(itLocale.nav.einvoices).toBe('Fatture elettroniche')
    expect(itLocale.nav.haccp).toBe('HACCP')
    expect([enLocale.nav.quality, enLocale.nav.einvoices, enLocale.nav.haccp]).toEqual(['Quality', 'E-invoices', 'HACCP'])
    const waveH = ['purchases', 'cooperative', 'bookings', 'products', 'retail']
    expect(waveH.map((id) => itLocale.nav[id])).toEqual(['Acquisti', 'Soci', 'Prenotazioni', 'Prodotto finito', 'Banco'])
    expect(waveH.map((id) => enLocale.nav[id])).toEqual(['Purchases', 'Members', 'Bookings', 'Finished products', 'Counter'])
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

// Wave F (amministrazione-sian-pacchetti.md §2 F0): ADM-3, ADM-4 and ADM-6 filled their pages in;
// each has its own tests (features/bottling, features/sian, features/byproducts). No placeholder left.

// Wave G (parere-ondata-g.md §0): WG-Q, WG-H and WG-F filled their pages in (features/quality,
// features/haccp and features/einvoicing have their tests). No placeholder left.

// Wave H (parere-ondata-h.md §0): WH-P, WH-B, WH-C, WH-E and WH-R filled their pages in (features/purchases,
// features/booking, features/cooperative, features/labels and features/retail have their tests). No placeholder left.

// WH-P filled the purchases in (parere-ondata-h.md §1): the route opens the page on the intakes, with
// a tab per part of the own account for the office, and reads only the intakes.
describe('the purchases route', () => {
  it('opens the own account on the intakes for the office and reads only', async () => {
    const json = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body })
    const fetchMock = vi.fn(async () => json({ count: 0, next: null, previous: null, results: [] }))
    vi.stubGlobal('fetch', fetchMock)
    const { Component } = route('purchases')
    render(<EuiProvider colorMode="light"><MemoryRouter initialEntries={['/purchases']}><Component user={as('office')} refreshUser={vi.fn()} /></MemoryRouter></EuiProvider>)
    expect(within(screen.getByTestId('purchases-page')).getByRole('heading', { name: 'Acquisti', level: 1 })).toBeInTheDocument()
    expect(screen.getAllByTestId(/^purchases-tab-/).map((tab) => tab.getAttribute('data-test-subj')))
      .toEqual(['intakes', 'partite', 'contracts', 'oil', 'sales', 'documents', 'payments'].map((id) => `purchases-tab-${id}`))
    expect(await screen.findByText('Nessuna assunzione')).toBeInTheDocument()
    const paths = fetchMock.mock.calls.map(([url, init = {}]) => `${init.method ?? 'GET'} ${new URL(String(url), 'http://test').pathname.replace(/^\/api\/v1/, '')}`)
    expect(new Set(paths)).toEqual(new Set(['GET /purchases/intakes/']))
  })
})

// WH-C filled the cooperative in (parere-ondata-h.md §2): the route opens its page, which reads its overview
// and, while cooperative_mode is off, shows its "off" state and writes nothing.
describe('the cooperative route', () => {
  it.each(['office', 'admin'])('opens the cooperative off for the %s and reads only its overview', async (role) => {
    const json = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body })
    const fetchMock = vi.fn(async () => json({ cooperative_mode: 'off', enabled: false, member_delivery_default: 'contribution',
      member_invoice_mode: 'cooperative_issues', advance_max_ratio: '0.80', campaign: { id: 1, label: '2026/27' },
      campaigns: [{ id: 1, label: '2026/27' }] }))
    vi.stubGlobal('fetch', fetchMock)
    const { Component } = route('cooperative')
    render(<EuiProvider colorMode="light"><MemoryRouter initialEntries={['/cooperative']}><Component user={as(role)} refreshUser={vi.fn()} /></MemoryRouter></EuiProvider>)
    expect(within(screen.getByTestId('cooperative-page')).getByRole('heading', { name: 'Soci', level: 1 })).toBeInTheDocument()
    expect(await screen.findByTestId('cooperative-off')).toBeInTheDocument()
    expect(screen.queryAllByTestId(/^cooperative-tab-/)).toHaveLength(0)
    const paths = fetchMock.mock.calls.map(([url, init = {}]) => `${init.method ?? 'GET'} ${new URL(String(url), 'http://test').pathname.replace(/^\/api\/v1/, '')}`)
    expect(paths).toEqual(['GET /cooperative/overview/'])
  })
})

// WH-B filled the bookings in (parere-ondata-h.md §3): the route opens its page on the day, for the
// office with its four tabs and for the tablet with the day and the list; it reads the overview,
// the slots and the bookings of the day, and writes nothing.
describe('the bookings route', () => {
  it.each([
    ['office', ['day', 'list', 'calendars', 'privacy']],
    ['tablet', ['day', 'list']],
  ])('opens the bookings on the day for the %s and reads only', async (role, tabs) => {
    const json = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body })
    const fetchMock = vi.fn(async (url) => {
      const path = new URL(String(url), 'http://test').pathname.replace(/^\/api\/v1/, '')
      if (path === '/booking/overview/') {
        return json({ enabled: false, confirmation: 'verify_contact', effective_confirmation: 'manual', queue_priority: 'none',
          channels: { sms: false, email: false }, privacy_notice: null, lines: [], pending_count: 0 })
      }
      if (path === '/booking/slots/') return json({ results: [] })
      return json({ count: 0, next: null, previous: null, results: [] })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { Component } = route('bookings')
    render(<EuiProvider colorMode="light"><MemoryRouter initialEntries={['/bookings']}><Component user={as(role)} refreshUser={vi.fn()} /></MemoryRouter></EuiProvider>)
    expect(within(screen.getByTestId('bookings-page')).getByRole('heading', { name: 'Prenotazioni', level: 1 })).toBeInTheDocument()
    expect(await screen.findByTestId('bookings-off')).toBeInTheDocument()
    expect(await screen.findByTestId('bookings-day-empty')).toBeInTheDocument()
    expect(screen.getAllByTestId(/^bookings-tab-/).map((tab) => tab.getAttribute('data-test-subj'))).toEqual(tabs.map((id) => `bookings-tab-${id}`))
    const paths = fetchMock.mock.calls.map(([url, init = {}]) => `${init.method ?? 'GET'} ${new URL(String(url), 'http://test').pathname.replace(/^\/api\/v1/, '')}`)
    expect(new Set(paths)).toEqual(new Set(['GET /booking/overview/', 'GET /booking/slots/', 'GET /booking/bookings/']))
  })
})

// WG-Q filled the quality in (parere-ondata-g.md §1): the route opens its page on the tanks, with its
// tabs; it reads the laboratories, the panels, the tanks (its filter) and their quality view, and
// writes nothing.
describe('the quality route', () => {
  it('opens the quality on the tanks and reads only', async () => {
    const json = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body })
    const fetchMock = vi.fn(async (url) => {
      const path = new URL(String(url), 'http://test').pathname.replace(/^\/api\/v1/, '')
      if (path === '/quality/tanks/') return json({ count: 0, next: null, previous: null, results: [] })
      return json([])
    })
    vi.stubGlobal('fetch', fetchMock)
    const { Component } = route('quality')
    render(<EuiProvider colorMode="light"><MemoryRouter initialEntries={['/quality']}><Component user={as('office')} refreshUser={vi.fn()} /></MemoryRouter></EuiProvider>)
    expect(within(screen.getByTestId('quality-page')).getByRole('heading', { name: 'Qualità', level: 1 })).toBeInTheDocument()
    expect(['tanks', 'samples', 'analyses', 'millings', 'registries', 'lines'].map((id) => screen.getByTestId(`quality-tab-${id}`).textContent))
      .toEqual(['Botti', 'Campioni', 'Analisi', 'Moliture e temperature', 'Laboratori e panel', 'Linee'])
    expect(await screen.findByTestId('quality-tanks-empty')).toHaveTextContent('Nessuna botte con questi filtri')
    const calls = fetchMock.mock.calls.map(([url, init = {}]) => `${init.method ?? 'GET'} ${new URL(String(url), 'http://test').pathname.replace(/^\/api\/v1/, '')}`)
    expect(new Set(calls)).toEqual(new Set(['GET /quality/laboratories/', 'GET /quality/panels/', 'GET /quality/tanks/', 'GET /storage-tanks/']))
    vi.unstubAllGlobals()
  })
})

// ADM-4 filled the SIAN registry in (amministrazione-sian-pacchetti.md §9.5): the route opens its
// page, with its title, its tabs and the notice that the export layout is provisional; it reads
// the lines, the codes, the SIAN policy and the campaigns, and writes nothing.
describe('the SIAN registry route', () => {
  it('opens the registry with its tabs and reads only', async () => {
    const json = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body })
    const fetchMock = vi.fn(async (url) => {
      const path = new URL(String(url), 'http://test').pathname.replace(/^\/api\/v1/, '')
      if (path === '/sian/operations/') return json({ count: 0, next: null, previous: null, results: [] })
      if (path === '/admin-policy/sian/') return json({ sian_four_eyes: false, sian_due_warning_days: 2 })
      return json({ results: [] })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { Component } = route('sian_registry')
    render(<EuiProvider colorMode="light"><MemoryRouter initialEntries={['/sian_registry']}><Component user={as('office')} refreshUser={vi.fn()} /></MemoryRouter></EuiProvider>)
    expect(within(screen.getByTestId('sian-page')).getByRole('heading', { name: 'Registro SIAN', level: 1 })).toBeInTheDocument()
    expect(screen.getByTestId('sian-provisional-notice')).toHaveTextContent('S-AGE-ABAA-C3-11002')
    expect(['drafts', 'confirmed', 'sent', 'submissions', 'all', 'codes'].map((id) => screen.getByTestId(`sian-tab-${id}`).textContent))
      .toEqual(['Da rivedere', 'Confermate', 'Inviate', 'Invii ed esiti', 'Tutte', 'Codici'])
    expect(await screen.findByTestId('sian-empty')).toHaveTextContent('Nessuna bozza da rivedere')
    const calls = fetchMock.mock.calls.map(([url, init = {}]) => `${init.method ?? 'GET'} ${new URL(String(url), 'http://test').pathname.replace(/^\/api\/v1/, '')}`)
    expect(new Set(calls)).toEqual(new Set(['GET /sian/operations/', 'GET /sian/codes/', 'GET /admin-policy/sian/', 'GET /campaigns/']))
    // the office neither rebuilds the drafts nor confirms them (policy sian_confirm_roles: admins)
    expect(screen.queryByTestId('sian-rebuild')).toBeNull()
    expect(screen.queryByTestId('sian-confirm')).toBeNull()
    vi.unstubAllGlobals()
  })
})

// The administrative rules with the real panels of the wave E packages (their own behaviour is
// covered by the feature tests): every tab reads its section of AdminPolicy, the compliance tab
// also the legal thresholds. The route is for ADMINS only; inside, a new version of a legal
// threshold is for the superuser only (thresholds.write), every policy is editable by both
// (compliance.policy, stock.admin, credits.policy, ADMINS for the notifications). The wave F
// sections: bottling (ADM-3) and sian (ADM-4) read their own policy. The wave G sections: quality
// (WG-Q), spreading and the pomace (WG-S), einvoicing (WG-F) read their sections, haccp (WG-H) its
// section, the registers and the retention report. The wave H sections: cooperative holds the H0
// placeholder (no request until WH-C); own_account (WH-P), booking (WH-B), labels (WH-E) and retail
// (WH-R) read their sections.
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
    // WG-H: the haccp section, its registers and the retention report
    '/admin-policy/haccp/': {
      haccp_retention_years: 5, haccp_expiry_warning_days: 30, haccp_storage_min_celsius: null, haccp_storage_max_celsius: null,
      updated_at: null, updated_by_username: null,
    },
    '/haccp/registers/': [{
      id: 1, code: 'cleaning', name: 'Pulizia e sanificazione', obligation: 'good_practice', is_active: false, expected_frequency_days: null,
      mode: 'entries', fields: [], warnings: [],
    }],
    '/haccp/retention/': {
      retention_years: 5, cutoff: '2021-11-25', entries: 0, held_by_open_non_conformities: 0, non_conformities: 0, documents: 0, automatic_purge: false,
    },
    '/admin-policy/quality/': {
      classification_analysis_required: 'block', classification_analysis_required_lampante: 'confirm', analysis_sample_after_last_load: 'block',
      analysis_max_age_days: 60, lab_accreditation_check: 'confirm', panel_recognition_check: 'confirm', cold_flag_mode: 'suggest',
      quality_document_retention_years: 5, cold_declaration_submitted_on: null, cold_declaration_ref: '', cold_declaration_withdrawn_on: null,
      updated_at: null, updated_by_username: null,
    },
    '/admin-policy/bottling/': {
      lot_format: 'L{yy}-{nnnn}', packaged_max_liters: '5.00', packaged_max_liters_catering: '25.00', bottling_density_min: '0.9000',
      bottling_density_max: '0.9300', bottling_autoclose: true, bottling_default_labelled: true, updated_at: null, updated_by: null,
      next_lot: { year: 2026, number: 7, code: 'L26-0007' },
    },
    '/admin-policy/sian/': {
      sian_confirm_roles: 'admins', sian_four_eyes: false, sian_rettifica_four_eyes: true, sian_due_warning_days: 2,
      sian_check_policies: {}, sian_export_adapter: 'provisional_csv_v0', sian_establishment_code: '', sian_operator_cuaa: '',
      sian_registry_start_date: null, sian_default_origin_code: '1', updated_at: null, updated_by: null, sian_reg_days: 6,
      checks: [{ code: 'code_valid', default: 'block', fixed: true, severity: 'block' }, { code: 'deadline', default: 'warn', fixed: false, severity: 'warn' }],
      adapters: [{ code: 'provisional_csv_v0', version: '0', official: false, description: '' }], categories: [], origin_codes: ['1', '2'],
    },
    // WG-S: the spreading section and its rule sets
    '/admin-policy/spreading/': { spreading_region: '', av_storage_warning_days: 25, updated_at: null, updated_by_username: null },
    // WG-F: the e-invoicing section
    '/admin-policy/einvoicing/': {
      einvoice_adapter: 'manual_xml_v1', rt_adapter: 'manual', einvoice_retention_years: 10, bollo_charged_to_customer: false,
      updated_at: null, updated_by_username: null,
    },
    '/spreading/rule-sets/': [],
    // WH-E: the labels section
    '/admin-policy/labels/': { tmc_default_months: 18, tmc_warning_months: 24, third_party_label_mode: 'lot_only', updated_at: null, updated_by_username: null },
    // WH-C: the cooperative section
    '/admin-policy/cooperative/': {
      cooperative_mode: 'off', member_delivery_default: 'contribution', share_nominal_value: null, share_value_min: null,
      share_value_max: null, advance_max_ratio: '0.80', member_invoice_mode: 'cooperative_issues', ristorno_withholding: 'off',
      prevalence_warning_ratio: '0.50', updated_at: null, updated_by_username: null,
    },
    // WH-B: the booking section
    '/admin-policy/booking/': {
      booking_enabled: false, booking_confirmation: 'verify_contact', booking_capacity_ratio: '0.80', booking_window_days: 14,
      booking_cutoff_hours: 12, booking_cancel_cutoff_hours: 6, booking_no_show_limit: 2, booking_queue_priority: 'none',
      booking_overbooking_ratio: '1.00', booking_retention_days: 90, updated_at: null, updated_by_username: null,
    },
    // WH-P: the own account section
    '/admin-policy/own_account/': {
      own_milling_pooling: 'per_supplier', own_milling_codes: 'b3', a1_aggregation: 'per_weighing', purchase_contract_required: 'confirm',
      perishable_olives: true, bulk_sale_unclassified: 'block', bulk_sale_invoice_mode: 'ask', self_invoice_deferred: 'off',
      einvoice_ali_comp: 'off', supplier_payment_due_warning_days: 5, supplier_payment_void_roles: 'admins', updated_at: null,
      updated_by_username: null,
    },
    // WH-R: the retail section
    '/admin-policy/retail/': {
      retail_require_rt_document: 'require', retail_s0_period: 'weekly', retail_return_restock: false, retail_bulk_sale: 'confirm',
      retail_void_roles: 'admins', updated_at: null, updated_by_username: null,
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
    const tabs = [
      'compliance', 'stock', 'credits', 'notifications', 'bottling', 'sian', 'byproducts', 'quality', 'spreading', 'einvoicing', 'haccp',
      'own_account', 'cooperative', 'booking', 'labels', 'retail',
    ]
    expect(tabs.map((id) => screen.getByTestId(`admin-policies-tab-${id}`).textContent))
      .toEqual([
        'Conformità', 'Giacenze', 'Crediti e incassi', 'Notifiche', 'Confezionamento', 'Registro SIAN', 'Sottoprodotti',
        'Qualità', 'Spandimento', 'Fatturazione elettronica', 'HACCP',
        'Conto proprio', 'Cooperativa', 'Prenotazioni', 'Etichette', 'Banco',
      ])
    expect(screen.queryByTestId('admin-policies-tab-plant')).toBeNull() // WH-I, optional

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

    // sian (ADM-4): the policy, editable by the ADMINS; a fixed check is shown read-only
    const sian = open('sian')
    expect(await within(sian).findByTestId('policy-sian-save')).toBeInTheDocument()
    expect(within(sian).getByTestId('policy-sian-roles')).toHaveValue('admins')
    expect(within(sian).getByTestId('policy-sian-roles')).not.toBeDisabled()
    expect(within(sian).getByTestId('policy-sian-check-code_valid-fixed')).toBeInTheDocument()
    expect(within(sian).getByTestId('policy-sian-check-deadline')).toHaveValue('')

    // by-products (ADM-6): the sale of an article not verified, editable by the ADMINS
    const byproducts = open('byproducts')
    expect(await within(byproducts).findByTestId('policy-byprod-unverified-confirm')).toBeInTheDocument()
    expect(within(byproducts).getByLabelText('Conferma dell\'ufficio')).toBeChecked()
    expect(within(byproducts).getByTestId('policy-byprod-save')).toBeInTheDocument()

    // WG-S: the pomace after the pit's policy, the spreading in its own tab
    expect(await within(byproducts).findByTestId('policy-pomace-save')).toBeInTheDocument()
    const spreading = open('spreading')
    expect(await within(spreading).findByTestId('policy-spreading-save')).toBeInTheDocument()

    // einvoicing (WG-F): the adapters, the retention years and the stamp duty, editable by the ADMINS
    const einvoicing = open('einvoicing')
    expect(await within(einvoicing).findByTestId('policy-einvoicing-adapter')).toHaveValue('manual_xml_v1')
    expect(within(einvoicing).getByTestId('policy-einvoicing-retention')).toHaveValue(10)
    expect(within(einvoicing).getByTestId('policy-einvoicing-adapter')).not.toBeDisabled()
    expect(within(einvoicing).getByTestId('policy-einvoicing-save')).toBeInTheDocument()

    // haccp (WG-H): the section, the registers and the retention report, editable by the ADMINS
    const haccp = open('haccp')
    expect(await within(haccp).findByTestId('policy-haccp-retention-years')).toHaveValue(5)
    expect(within(haccp).getByTestId('policy-haccp-save')).toBeInTheDocument()
    expect(await within(haccp).findByTestId('policy-haccp-register-active-cleaning')).not.toBeDisabled()
    expect(await within(haccp).findByTestId('policy-haccp-retention-counts')).toBeInTheDocument()

    // quality (WG-Q): the policy, editable by the ADMINS
    const quality = open('quality')
    expect(await within(quality).findByTestId('policy-quality-save')).toBeInTheDocument()
    expect(within(quality).getByTestId('policy-quality-classification-analysis-required')).toHaveValue('block')
    expect(within(quality).getByTestId('policy-quality-cold-flag-mode')).not.toBeDisabled()

    // labels (WH-E): the TMC proposed and its warning, the label of the third-party lots, editable by the ADMINS
    const labels = open('labels')
    expect(await within(labels).findByTestId('policy-labels-tmc_default_months')).toHaveValue(18)
    expect(within(labels).getByTestId('policy-labels-third_party_label_mode')).not.toBeDisabled()
    expect(within(labels).getByTestId('policy-labels-save')).toBeInTheDocument()

    // booking (WH-B): the section, editable by the ADMINS
    const booking = open('booking')
    expect(await within(booking).findByTestId('policy-booking-booking_window_days')).toHaveValue(14)
    expect(within(booking).getByTestId('policy-booking-booking_confirmation')).toHaveValue('verify_contact')
    expect(within(booking).getByTestId('policy-booking-booking_window_days')).not.toBeDisabled()
    expect(within(booking).getByTestId('policy-booking-save')).toBeInTheDocument()

    // own account (WH-P): the section, editable by the ADMINS
    const ownAccount = open('own_account')
    expect(await within(ownAccount).findByTestId('policy-own-account-own_milling_pooling')).toHaveValue('per_supplier')
    expect(within(ownAccount).getByTestId('policy-own-account-supplier_payment_due_warning_days')).toHaveValue(5)
    expect(within(ownAccount).getByTestId('policy-own-account-own_milling_codes')).not.toBeDisabled()
    expect(within(ownAccount).getByTestId('policy-own-account-save')).toBeInTheDocument()

    // retail (WH-R): the counter's rules, editable by the ADMINS
    const retail = open('retail')
    expect(await within(retail).findByTestId('policy-retail-retail_s0_period')).toHaveValue('weekly')
    expect(within(retail).getByTestId('policy-retail-retail_void_roles')).not.toBeDisabled()
    expect(within(retail).getByTestId('policy-retail-save')).toBeInTheDocument()

    // cooperative (WH-C): the mode, off, editable by the ADMINS
    const cooperative = open('cooperative')
    expect(await within(cooperative).findByTestId('policy-cooperative-cooperative_mode')).toHaveValue('off')
    expect(within(cooperative).getByTestId('policy-cooperative-advance_max_ratio')).toHaveValue('0.80')
    expect(within(cooperative).getByTestId('policy-cooperative-cooperative_mode')).not.toBeDisabled()
    expect(within(cooperative).getByTestId('policy-cooperative-save')).toBeInTheDocument()

    // every panel read its own section, and nothing was written
    expect(new Set(requests())).toEqual(new Set([
      'GET /admin-policy/compliance/', 'GET /regulatory-thresholds/', 'GET /admin-policy/stock/', 'GET /admin-policy/credits/',
      'GET /admin-policy/notifications/', 'GET /admin-policy/byproducts/', 'GET /admin-policy/bottling/',
      'GET /admin-policy/sian/', 'GET /admin-policy/haccp/', 'GET /haccp/registers/', 'GET /haccp/retention/',
      'GET /admin-policy/spreading/', 'GET /spreading/rule-sets/', 'GET /admin-policy/quality/',
      'GET /admin-policy/einvoicing/', 'GET /admin-policy/labels/', 'GET /admin-policy/booking/', 'GET /admin-policy/own_account/',
      'GET /admin-policy/retail/', 'GET /admin-policy/cooperative/',
    ]))
  })
})
