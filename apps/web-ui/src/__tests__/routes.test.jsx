import { fireEvent, render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import { CAPABILITIES, ROUTES, can, canAccess, landingPathFor } from '../routes'
import * as capabilities from '../capabilities'
import itLocale from '../locales/it/translation.json'
import enLocale from '../locales/en/translation.json'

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

  it('has a menu label in Italian and English for every route', () => {
    for (const { id } of ROUTES) {
      expect(typeof itLocale.nav[id], `it nav.${id}`).toBe('string')
      expect(typeof enLocale.nav[id], `en nav.${id}`).toBe('string')
    }
    expect(itLocale.nav.self_use).toBe('Autoconsumo')
    expect(itLocale.nav.reconciliation).toBe('Riconciliazione')
    expect(itLocale.nav.admin_policies).toBe('Regole amministrative')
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

// The price list (F3) and the notice templates (F8) became real pages in wave D, covered by
// their own page tests and E2E; credits stays a placeholder until wave E, and so do the
// self-use view (ADM-1) and the reconciliation (WP-PAG+ADM-5).
describe('Phase 2 placeholder pages', () => {
  it.each([
    ['credits', 'Crediti aperti', 'credits-placeholder'],
    ['self_use', 'Autoconsumo', 'selfuse-placeholder'],
    ['reconciliation', 'Riconciliazione', 'recon-placeholder'],
  ])('%s shows its title and calls no API', (id, title, testSubj) => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { Component } = route(id)
    render(<EuiProvider colorMode="light"><Component user={as('admin')} /></EuiProvider>)
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
    expect(screen.getByTestId(testSubj)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('AdminPoliciesPage (amministrazione-sian-pacchetti.md §1.3)', () => {
  it('has one tab per policy section, each with the panel of its package, and calls no API', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { Component } = route('admin_policies')
    render(<EuiProvider colorMode="light"><Component user={as('admin')} refreshUser={vi.fn()} /></EuiProvider>)
    expect(screen.getByRole('heading', { name: 'Regole amministrative' })).toBeInTheDocument()
    const tabs = ['compliance', 'stock', 'credits', 'notifications']
    expect(tabs.map((id) => screen.getByTestId(`admin-policies-tab-${id}`).textContent))
      .toEqual(['Conformità', 'Giacenze', 'Crediti e incassi', 'Notifiche'])
    // the first section is open; the others open on their tab
    expect(screen.getByTestId('admin-policies-tab-compliance')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('admin-policies-panel-compliance')).toBeInTheDocument()
    for (const id of tabs.slice(1)) {
      fireEvent.click(screen.getByTestId(`admin-policies-tab-${id}`))
      expect(screen.getByTestId(`admin-policies-tab-${id}`)).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByTestId(`admin-policies-panel-${id}`)).toBeInTheDocument()
      expect(screen.queryByTestId('admin-policies-panel-compliance')).toBeNull()
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
