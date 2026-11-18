import { describe, expect, it } from 'vitest'
import itLocale from '../../locales/it/translation.json'
import enLocale from '../../locales/en/translation.json'
import { NOTIFICATION_TYPES, defaultPreferencesFor, notificationLabelKey, notificationTypesFor } from '../notificationTypes'

// The one list of the UI, the mirror of apps/backend/oilmill/notification_prefs.py
// (amministrazione-sian-pacchetti.md §2 E0).
const ALL = ['customer.created', 'customer.updated', 'weighing.created', 'weighing.updated', 'queue.created', 'queue.updated']
const ROLES = ['superuser', 'admin', 'office', 'tablet', 'forklift', 'viewer']
const lookup = (tree, key) => key.split('.').reduce((node, part) => node?.[part], tree)

describe('notificationTypes', () => {
  it('lists the types of notification_prefs.NOTIFICATION_TYPES, in their order, and cannot be changed', () => {
    expect([...NOTIFICATION_TYPES]).toEqual(ALL)
    expect(() => { NOTIFICATION_TYPES.push('x.y') }).toThrow(TypeError)
  })

  it.each(ROLES)('lets %s choose every type (no staff types before WP-NOT)', (role) => {
    expect(notificationTypesFor(role)).toEqual(ALL)
  })

  it('starts each role with the backend defaults', () => {
    expect(Object.fromEntries(ROLES.map((role) => [role, defaultPreferencesFor(role)]))).toEqual({
      superuser: ALL,
      admin: ALL,
      office: ALL,
      tablet: ['customer.created', 'weighing.created', 'weighing.updated'],
      forklift: ['weighing.created', 'weighing.updated'],
      viewer: [],
    })
    expect(defaultPreferencesFor(undefined)).toEqual(ALL)
    expect(defaultPreferencesFor('constructor')).toEqual(ALL)
  })

  it('has a label in Italian and English for every type', () => {
    for (const type of NOTIFICATION_TYPES) {
      expect(typeof lookup(itLocale, notificationLabelKey(type)), type).toBe('string')
      expect(typeof lookup(enLocale, notificationLabelKey(type)), type).toBe('string')
    }
    expect(notificationLabelKey('queue.updated')).toBe('notification_events.titles.queue_updated')
  })
})
