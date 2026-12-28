import { describe, expect, it, vi } from 'vitest'
import { notificationLink } from '../notificationLinks'
import { captureLaunchNotification, takeLaunchNotification } from '../../../pwa/launch'
import { notificationUrl } from '../../../pwa/notificationData'

const as = (role) => ({ id: 3, role })

describe('notification links', () => {
  it.each([
    ['office', { path: '/weighings', focus: { type: 'weighing', page: 'weighings', id: 7 } }],
    ['forklift', { path: '/weighings', focus: { type: 'weighing', page: 'weighings', id: 7 } }],
    ['tablet', { path: '/tablet_customers' }],
    ['viewer', null],
  ])('weighing.created opens the first page %s may open', (role, link) => {
    expect(notificationLink('weighing.created', { event: 'weighing.created', id: 7 }, as(role))).toEqual(link)
  })

  it.each([
    ['admin', { path: '/queue', focus: { type: 'queue', page: 'queue', id: 12 } }],
    ['tablet', { path: '/queue', focus: { type: 'queue', page: 'queue', id: 12 } }],
    ['forklift', { path: '/tablet_customers' }],
    ['viewer', null],
  ])('queue.updated opens the first page %s may open', (role, link) => {
    expect(notificationLink('queue.updated', { event: 'queue.updated', id: 12, status: 'completed' }, as(role))).toEqual(link)
  })

  it('sends weighing.updated and queue.created where their kind goes', () => {
    expect(notificationLink('weighing.updated', { id: 7 }, as('tablet'))).toEqual({ path: '/tablet_customers' })
    expect(notificationLink('weighing.updated', { id: 7 }, as('office'))).toEqual({ path: '/weighings', focus: { type: 'weighing', page: 'weighings', id: 7 } })
    expect(notificationLink('queue.created', { id: 12 }, as('forklift'))).toEqual({ path: '/tablet_customers' })
    expect(notificationLink('queue.created', { id: 12 }, as('viewer'))).toBeNull()
  })

  it('opens the page without a highlight when the id is missing', () => {
    expect(notificationLink('queue.updated', { event: 'queue.updated' }, as('office'))).toEqual({ path: '/queue' })
  })

  it('uses the links of the staff toasts for the staff events', () => {
    expect(notificationLink('credit.overdue', { count: 3 }, as('office'))).toEqual({ path: '/credits?status=overdue' })
    expect(notificationLink('oil_correction.requested', { ticket_id: 11 }, as('admin'))).toEqual({ path: '/queue', focus: { type: 'queue', page: 'queue', id: 11 } })
  })

  it('has no link for an event it does not know', () => {
    expect(notificationLink('customer.created', { id: 4 }, as('office'))).toBeNull()
  })
})

describe('the window opened by a notification', () => {
  const at = (search) => ({ location: { pathname: '/', search, hash: '' }, history: { state: { idx: 0 }, replaceState: vi.fn() } })

  it('reads the notification before the router and removes it from the address', () => {
    const url = notificationUrl({ event: 'queue.updated', id: 12, status: 'completed' })
    const { location, history } = at(`${url.slice(1)}&lang=it`)
    captureLaunchNotification(location, history)
    expect(history.replaceState).toHaveBeenCalledWith({ idx: 0 }, '', '/?lang=it')
    expect(takeLaunchNotification()).toEqual({ event: 'queue.updated', data: { event: 'queue.updated', id: 12, status: 'completed' } })
    expect(takeLaunchNotification()).toBeNull()
  })

  it('keeps nothing but the event, ids and state from the address', () => {
    const { location, history } = at('?notification=portal.locked&weighing_id=59&status=disabled&url=https%3A%2F%2Fevil.example&name=Mario')
    captureLaunchNotification(location, history)
    expect(takeLaunchNotification()).toEqual({ event: 'portal.locked', data: { event: 'portal.locked', weighing_id: 59, status: 'disabled' } })
    expect(history.replaceState).toHaveBeenCalledWith({ idx: 0 }, '', '/?url=https%3A%2F%2Fevil.example&name=Mario')
  })

  it('leaves any other address alone', () => {
    const { location, history } = at('?lang=it')
    captureLaunchNotification(location, history)
    expect(history.replaceState).not.toHaveBeenCalled()
    expect(takeLaunchNotification()).toBeNull()
  })
})
