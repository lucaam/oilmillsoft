import { render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import { CAPABILITIES, ROUTES, can, canAccess, landingPathFor } from '../routes'
import * as capabilities from '../capabilities'
import capabilitiesSource from '../capabilities.js?raw'
import itLocale from '../locales/it/translation.json'
import enLocale from '../locales/en/translation.json'

const route = (id) => ROUTES.find((item) => item.id === id)
const ROLES = ['superuser', 'admin', 'office', 'tablet', 'forklift', 'viewer']
const as = (role) => ({ role, username: `e2e.${role}` })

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
    const allowed = (id) => ROLES.filter((role) => canAccess(route(id), role))
    expect(route('price_list').path).toBe('/price_list')
    expect(route('notification_templates').path).toBe('/notification_templates')
    expect(allowed('price_list')).toEqual(['superuser', 'admin', 'office'])
    expect(allowed('notification_templates')).toEqual(['superuser', 'admin'])
  })

  it('opens the credits to the office, never to the tablet, the forklift or the viewer', () => {
    expect(route('credits').path).toBe('/credits')
    expect(ROLES.filter((role) => canAccess(route('credits'), role))).toEqual(['superuser', 'admin', 'office'])
  })

  it('has a menu label in Italian and English for every route', () => {
    for (const { id } of ROUTES) {
      expect(typeof itLocale.nav[id], `it nav.${id}`).toBe('string')
      expect(typeof enLocale.nav[id], `en nav.${id}`).toBe('string')
    }
  })
})

// The same groups as apps/backend/oilmill/permissions.py and the rules of the services.
const ADMINS = ['superuser', 'admin']
const STAFF = [...ADMINS, 'office']
const EXPECTED = {
  'queue.manage': [...STAFF, 'tablet'],
  'queue.notify_customer': STAFF,
  'weighings.manage': [...STAFF, 'forklift'],
  'weighings.price': STAFF,
  'weighings.edit_validated': ADMINS,
  'weighings.invalidate': STAFF,
  'customers.manage': STAFF,
  'revenue.reprice': ADMINS,
  'users.manage_superusers': ['superuser'],
  'settings.operational': ADMINS,
  'offline.customer_ops': STAFF,
  'price_list.write': ADMINS,
  'charges.reopen': ADMINS,
  'cultivars.write': ADMINS,
  'notice_templates.write': ADMINS,
  'charges.edit': STAFF,
  'delivery.record': STAFF,
  'campaign_stats.read': STAFF,
  'receipt.print': [...STAFF, 'forklift'],
  'provenance.edit': [...STAFF, 'forklift'],
  // fase-2-pagamenti-e-limiti.md §2.9
  'credits.read': STAFF,
  'payments.write': STAFF,
  'credits.remind': STAFF,
  'payments.void': ADMINS,
  'thresholds.write': ['superuser'], // PATCH /regulatory-thresholds/: superuser (§2.3, §2.9)
}

describe('routes.can', () => {
  it('declares exactly the capabilities of UX WP0, WP0-FE and the payments spec', () => {
    expect(Object.keys(CAPABILITIES).sort()).toEqual(Object.keys(EXPECTED).sort())
  })

  it('is the one of src/capabilities.js, a module that imports nothing', () => {
    // pages and features import it from there: importing routes.jsx would be a cycle
    // (routes -> pages -> features -> routes) where a module-level use breaks the startup
    expect(can).toBe(capabilities.can)
    expect(CAPABILITIES).toBe(capabilities.CAPABILITIES)
    expect(capabilitiesSource).not.toMatch(/^\s*import\s/m)
  })

  it.each(Object.entries(EXPECTED))('%s is granted to %j only', (capability, roles) => {
    expect(ROLES.filter((role) => can(as(role), capability))).toEqual(roles)
  })

  it('denies anonymous users, unknown roles and unknown capabilities', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(can(null, 'queue.manage')).toBe(false)
    expect(can({}, 'queue.manage')).toBe(false)
    expect(can(as('guest'), 'queue.manage')).toBe(false)
    expect(can(as('superuser'), 'queue.manag')).toBe(false)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('queue.manag'))
  })

  it('cannot be widened at runtime', () => {
    expect(() => { CAPABILITIES['price_list.write'].push('office') }).toThrow(TypeError)
    expect(can(as('office'), 'price_list.write')).toBe(false)
  })
})

// The price list (F3) and the notice templates (F8) became real pages in wave D, covered by
// their own page tests and E2E; credits stays a placeholder until wave E.
describe('Phase 2 placeholder pages', () => {
  it.each([
    ['credits', 'Crediti aperti', 'credits-placeholder'],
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
