import { ROUTES, canAccess, landingPathFor } from '../routes'

const route = (id) => ROUTES.find((item) => item.id === id)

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
})
