import { describe, expect, it } from 'vitest'
import { NAVIGATION_DENYLIST, isAppNavigation, isBrandingRequest } from '../navigation'

const request = (path, sameOrigin = true) => ({ url: new URL(path, 'https://frantoio.example'), sameOrigin })

describe('service worker navigations', () => {
  it('has exactly the denylist of the spec', () => {
    expect(NAVIGATION_DENYLIST.map(String)).toEqual([
      '/^\\/api\\//',
      '/^\\/ws\\//',
      '/^\\/admin\\//',
      '/^\\/static\\//',
      '/^\\/media\\//',
      '/^\\/healthz(?:[/?]|$)/',
      '/^\\/manuale(?:[/?]|$)/',
    ])
  })

  it.each([
    '/api/v1/auth/state/',
    '/ws/operations/',
    '/admin/',
    '/admin/login/?next=/admin/',
    '/static/admin/css/base.css',
    '/media/logo.png',
    '/media/branding/logo.png',
    '/healthz',
    '/healthz?full=1',
    '/manuale',
    '/manuale/',
    '/manuale/utente/coda/',
  ])('leaves %s to the network', (path) => {
    expect(isAppNavigation(path)).toBe(false)
  })

  it.each([
    '/',
    '/queue',
    '/weighings?customer=12',
    '/administration',
    '/tablet_customers',
    '/public/booking',
    '/?notification=queue.updated&id=12',
    '/manuale-interno',
    '/healthzone',
  ])('answers %s with the app shell', (path) => {
    expect(isAppNavigation(path)).toBe(true)
  })

  it('keeps only the branding of this origin at runtime', () => {
    expect(isBrandingRequest(request('/media/branding/logo.png'))).toBe(true)
    expect(isBrandingRequest(request('/media/uploads/scan.pdf'))).toBe(false)
    expect(isBrandingRequest(request('/api/v1/branding/'))).toBe(false)
    expect(isBrandingRequest(request('https://cdn.example/media/branding/logo.png', false))).toBe(false)
  })
})
