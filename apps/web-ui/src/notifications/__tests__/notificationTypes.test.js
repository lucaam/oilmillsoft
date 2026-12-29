import { describe, expect, it } from 'vitest'
import {
  NOTIFICATION_TYPES,
  STAFF_NOTIFICATION_TYPES,
  defaultPreferencesFor,
  notificationLabelKey,
  notificationTypesFor,
} from '../notificationTypes'
import { messages } from '../../locales'

const itLocale = messages('it')
const enLocale = messages('en')

// The one list of the UI, the mirror of apps/backend/oilmill/notification_prefs.py
// (amministrazione-sian-pacchetti.md §2 E0, §7.3 WP-NOT).
const OPERATIONS = ['customer.created', 'customer.updated', 'weighing.created', 'weighing.updated', 'queue.created', 'queue.updated']
const OFFICE = [
  'credit.overdue', 'payment.recorded', 'pickup.open_balance', 'oil_correction.requested', 'oil_correction.decided',
  'oil_correction.reminder', 'compliance.override', 'reconciliation.digest', 'sian.due', 'portal.locked',
  'oil_correction.threshold_crossed', // the domain review of wave E (A3)
  'haccp.document_expired', 'haccp.document_expiring', // WG-H: the compliance documents of the HACCP
  'booking.requested', // WH-B: a booking waiting for the office's confirmation
]
const ALL = [...OPERATIONS, ...OFFICE]
const lookup = (tree, key) => key.split('.').reduce((node, part) => node?.[part], tree)

describe('notificationTypes', () => {
  it('lists the types of notification_prefs.NOTIFICATION_TYPES, in their order, and cannot be changed', () => {
    expect([...NOTIFICATION_TYPES]).toEqual(ALL)
    expect([...STAFF_NOTIFICATION_TYPES]).toEqual(OFFICE)
    expect(() => { NOTIFICATION_TYPES.push('x.y') }).toThrow(TypeError)
  })

  it.each(['superuser', 'admin', 'office'])('lets %s choose every type, the office ones too', (role) => {
    expect(notificationTypesFor(role)).toEqual(ALL)
  })

  it.each(['tablet', 'forklift', 'viewer', undefined])('never offers the office types to %s', (role) => {
    expect(notificationTypesFor(role)).toEqual(OPERATIONS)
  })

  it('starts each role with the backend defaults', () => {
    expect(Object.fromEntries(['superuser', 'admin', 'office', 'tablet', 'forklift', 'viewer'].map((role) => [role, defaultPreferencesFor(role)]))).toEqual({
      superuser: ALL,
      admin: ALL,
      office: ALL,
      tablet: ['customer.created', 'weighing.created', 'weighing.updated', 'queue.created', 'queue.updated'],
      forklift: ['weighing.created', 'weighing.updated', 'queue.created', 'queue.updated'],
      viewer: [],
    })
    expect(defaultPreferencesFor(undefined)).toEqual(OPERATIONS)
    expect(defaultPreferencesFor('constructor')).toEqual(OPERATIONS)
  })

  it('has a label in Italian and English for every type', () => {
    for (const type of NOTIFICATION_TYPES) {
      expect(typeof lookup(itLocale, notificationLabelKey(type)), type).toBe('string')
      expect(typeof lookup(enLocale, notificationLabelKey(type)), type).toBe('string')
    }
    expect(notificationLabelKey('queue.updated')).toBe('notification_events.titles.queue_updated')
    expect(notificationLabelKey('oil_correction.requested')).toBe('notification_events.titles.oil_correction_requested')
    expect(lookup(itLocale, notificationLabelKey('credit.overdue'))).toBe('Crediti scaduti')
    expect(lookup(itLocale, notificationLabelKey('oil_correction.requested'))).toBe('Correzioni da confermare')
  })
})
