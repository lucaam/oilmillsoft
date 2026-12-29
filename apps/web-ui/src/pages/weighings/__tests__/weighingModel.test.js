import { describe, expect, it } from 'vitest'
import {
  linkReissued,
  canAssign,
  canDelete,
  canEditPrice,
  canEditWeights,
  canEnqueue,
  canInvalidate,
  canReissue,
  canUnqueue,
  canValidate,
  decorateWeighing,
  groupPendingOperations,
  millLocalOf,
  millLocalToIso,
  normalizePeriod,
  periodStart,
  permissionsFor,
  provisionalWeighing,
  weighingStatus,
} from '../weighingModel'

const t = (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key)
const CUSTOMER = { id: 41, customer_number: 'C0041', full_name: 'Cliente E2E 41' }
const weighing = (change = {}) => ({
  id: 9, version: 3, customer: CUSTOMER, is_validated: false, queue_ticket_id: null, queue_ticket_status: null,
  net_kg: '410.000', applied_price_per_kg: '0.1235', source: 'manual', source_ref: '', movement_type: 1, ...change,
})
const OP = '0f8fad5b-d9cb-469f-a165-70867728950e'

describe('period', () => {
  // 13/11/2026 at 00:30 in Rome is still 12/11 at 23:30 UTC: the mill's day counts
  const now = new Date('2026-11-12T23:30:00Z')
  it('starts at midnight in Rome, today or 6 days before; "all" has no start', () => {
    expect(periodStart('today', now)).toBe('2026-11-13T00:00:00')
    expect(periodStart('week', now)).toBe('2026-11-07T00:00:00')
    expect(periodStart('all', now)).toBeNull()
  })

  it('falls back to today for anything unknown in the address', () => {
    expect(normalizePeriod('week')).toBe('week')
    expect(normalizePeriod('yesterday')).toBe('today')
    expect(normalizePeriod(null)).toBe('today')
  })
})

describe('status and rights (the rules of services/weighings.py)', () => {
  const office = permissionsFor({ role: 'office' })
  const admin = permissionsFor({ role: 'admin' })
  const forklift = permissionsFor({ role: 'forklift' })

  it('reads the status from the customer and the validation', () => {
    expect(weighingStatus(weighing({ customer: null }))).toBe('no_customer')
    expect(weighingStatus(weighing())).toBe('unvalidated')
    expect(weighingStatus(weighing({ is_validated: true }))).toBe('validated')
    expect(weighingStatus(weighing({ pending_validation: true }))).toBe('validated')
  })

  it('never lets the forklift price, delete, reissue the QR or undo a validation', () => {
    const open = weighing()
    expect(canEditPrice(forklift, open)).toBe(false)
    expect(canDelete(forklift, open)).toBe(false)
    expect(canReissue(forklift, open)).toBe(false)
    expect(canInvalidate(forklift, weighing({ is_validated: true }))).toBe(false)
    expect(canUnqueue(forklift, weighing({ is_validated: true, queue_ticket_id: 4, queue_ticket_status: 'queued' }))).toBe(false)
    expect(canValidate(forklift, open)).toBe(true)
    expect(canAssign(forklift, weighing({ customer: null }))).toBe(true)
  })

  it('leaves a validated weighing to the administrators for price and deletion', () => {
    const validated = weighing({ is_validated: true })
    expect(canEditPrice(office, validated)).toBe(false)
    expect(canDelete(office, validated)).toBe(false)
    expect(canEditPrice(admin, validated)).toBe(true)
    expect(canDelete(admin, validated)).toBe(true)
    expect(canInvalidate(office, validated)).toBe(true)
  })

  it('locks a weighing whose partita started milling', () => {
    const milling = weighing({ is_validated: true, queue_ticket_id: 4, queue_ticket_status: 'milling' })
    expect(canDelete(admin, milling)).toBe(false)
    expect(canInvalidate(admin, milling)).toBe(false)
    expect(canUnqueue(admin, milling)).toBe(false)
    expect(canUnqueue(office, weighing({ is_validated: true, queue_ticket_id: 4, queue_ticket_status: 'queued' }))).toBe(true)
  })

  it('queues a validated weighing with a customer and no partita only', () => {
    expect(canEnqueue(office, weighing({ is_validated: true }))).toBe(true)
    expect(canEnqueue(office, weighing())).toBe(false)
    expect(canEnqueue(office, weighing({ is_validated: true, queue_ticket_id: 4, queue_ticket_status: 'queued' }))).toBe(false)
    // a change of customer still waiting: the partita would go to the server's customer
    expect(canEnqueue(office, weighing({ is_validated: true, pending_customer: 'C0042' }))).toBe(false)
    expect(canAssign(office, weighing({ is_validated: true }))).toBe(false)
  })
})

describe('rows', () => {
  it('precomputes the fields of chips, filters and the amount at the cent (half up)', () => {
    const row = decorateWeighing(weighing({ queue_ticket_id: 4, queue_ticket_status: 'queued', is_validated: true }), { t })
    expect(row).toMatchObject({
      customer_label: 'C0041 Cliente E2E 41',
      status_key: 'validated',
      source_key: 'manual',
      movement_key: 'entry',
      in_queue: true,
      amount: '50.64', // 0.1235 × 410: float maths said 50.63
      sync: null,
    })
  })

  it('shows the masked name of the device cache, and the operations still waiting', () => {
    const cached = weighing({ customer: { id: 41, customer_number: 'C0041', masked: 'C*** E***' } })
    const items = [{ id: OP, type: 'weighing.validate', state: 'pending', displayState: 'pending', resource: 'weighing:9', request: { path: '/weighings/9/validate/' } }]
    const row = decorateWeighing(cached, { t, items })
    expect(row.customer_label).toBe('C0041 C*** E***')
    expect(row).toMatchObject({ sync: 'pending', pending_validation: true, status_key: 'validated' })
    expect(decorateWeighing(cached, { t, items: [{ ...items[0], state: 'conflict', displayState: 'conflict' }] }).sync).toBe('conflict')
  })

  it('groups the operations by weighing, or by the creation still waiting', () => {
    const creation = { id: OP, type: 'weighing.create_manual', state: 'pending', resource: `weighing:op:${OP}`, request: { path: '/weighings/manual/', body: { customer_id: 41, gross_kg: '333' } }, label: { params: { customer: 'C0041' } } }
    const validateCreated = { id: 'v1', type: 'weighing.validate', state: 'pending', resource: `weighing:op:${OP}`, request: { path: `/weighings/{ref:${OP}.id}/validate/` } }
    const validateSent = { ...validateCreated, id: 'v2', request: { path: '/weighings/77/validate/' } } // the creation was answered
    const assign = { id: 'a1', type: 'weighing.assign_customer', state: 'conflict', resource: 'weighing:12', request: { path: '/weighings/12/assign-customer/' } }
    const done = { id: 'd1', type: 'weighing.validate', state: 'done', resource: 'weighing:13', request: { path: '/weighings/13/validate/' } }
    const other = { id: 'q1', type: 'queue.set_status', state: 'pending', resource: 'ticket:1', request: { path: '/queue-tickets/1/set-status/' } }
    const grouped = groupPendingOperations([creation, validateCreated, validateSent, assign, done, other])
    expect(grouped.creations).toEqual([creation])
    expect(grouped.byCreation.get(OP)).toEqual([validateCreated])
    expect(grouped.byId.get('77')).toEqual([validateSent])
    expect(grouped.byId.get('12')).toEqual([assign])
    expect(grouped.byId.has('13')).toBe(false)
  })

  it('makes a provisional row of a weighing created offline, without a number', () => {
    const creation = {
      id: OP,
      type: 'weighing.create_manual',
      state: 'pending',
      displayState: 'pending',
      resource: `weighing:op:${OP}`,
      request: { body: { customer_id: 41, gross_kg: '333', occurred_at: '2026-11-13T10:00:00+01:00', movement_type: 1 } },
      label: { params: { customer: 'C0041', kg: '333' } },
    }
    const row = provisionalWeighing(creation, { t })
    expect(row).toMatchObject({ id: `op:${OP}`, opId: OP, provisional: true, gross_kg: '333', status_key: 'unvalidated', sync: 'pending', customer_label: 'C0041' })
    const office = permissionsFor({ role: 'office' })
    expect(canValidate(office, row)).toBe(true)
    // the other actions wait for the number
    expect(canDelete(office, row)).toBe(false)
    expect(canEditPrice(office, row)).toBe(false)
    expect(canEnqueue(office, row)).toBe(false)
    expect(canAssign(office, row)).toBe(false)
    const validating = provisionalWeighing(creation, { t, items: [{ id: 'v', type: 'weighing.validate', state: 'pending', resource: `weighing:op:${OP}` }] })
    expect(validating).toMatchObject({ pending_validation: true, status_key: 'validated' })
  })
})

describe('the date and time of a manual weighing, on the mill\'s clock', () => {
  it('sends the offset of Europe/Rome on that day, summer time included', () => {
    expect(millLocalToIso('2026-12-28T10:30')).toBe('2026-12-28T10:30:00+01:00')
    expect(millLocalToIso('2026-07-01T00:15')).toBe('2026-07-01T00:15:00+02:00')
    expect(millLocalToIso('2026-03-29T03:30')).toBe('2026-03-29T03:30:00+02:00')
    expect(millLocalToIso('')).toBeNull()
  })

  it('shows an instant of the API as the mill reads it', () => {
    expect(millLocalOf('2026-12-28T09:30:00Z')).toBe('2026-12-28T10:30')
    expect(millLocalOf('2026-07-01T00:15:00+02:00')).toBe('2026-07-01T00:15')
  })
})

describe('who corrects the weights', () => {
  const forklift = permissionsFor({ role: 'forklift' })
  const office = permissionsFor({ role: 'office' })
  const admin = permissionsFor({ role: 'admin' })
  const open = { id: 1, is_validated: false, queue_ticket_id: null }
  it('intake roles until the partita mills, administrators once validated', () => {
    expect(canEditWeights(forklift, open)).toBe(true)
    expect(canEditWeights(office, { ...open, queue_ticket_id: 4, queue_ticket_status: 'queued' })).toBe(true)
    expect(canEditWeights(office, { ...open, queue_ticket_id: 4, queue_ticket_status: 'milling' })).toBe(false)
    expect(canEditWeights(office, { ...open, is_validated: true })).toBe(false)
    expect(canEditWeights(admin, { ...open, is_validated: true })).toBe(true)
    expect(canEditWeights(office, { ...open, provisional: true })).toBe(false)
    expect(canEditWeights(office, { ...open, sync: 'pending' })).toBe(false)
    expect(canEditWeights(permissionsFor({ role: 'viewer' }), open)).toBe(false)
  })
})

describe('a change of customer and the receipt already printed', () => {
  const printed = { id: 10, receipt_number: 4, customer: { id: 41 } }
  it('the server\'s answer decides when it says so', () => {
    expect(linkReissued(printed, { id: 10, customer: { id: 41 }, public_link_reissued: true })).toBe(true)
    expect(linkReissued(printed, { id: 10, customer: { id: 42 }, public_link_reissued: false })).toBe(false)
  })
  it('otherwise a different customer means a new link', () => {
    expect(linkReissued(printed, { id: 10, customer: { id: 42 } })).toBe(true)
    expect(linkReissued(printed, { id: 10, customer: { id: 41 } })).toBe(false)
    expect(linkReissued({ ...printed, customer: null }, { id: 10, customer: { id: 42 } })).toBe(false)
  })
  it('without a printed receipt there is nothing to reprint', () => {
    expect(linkReissued({ ...printed, receipt_number: null }, { id: 10, customer: { id: 42 }, public_link_reissued: true })).toBe(false)
    expect(linkReissued(printed, undefined)).toBe(false)
  })
})
