// The notification types a user can choose, and the choice a new account starts with per role:
// the one list of the UI (docs/specs/amministrazione-sian-pacchetti.md §2 E0), the mirror of
// apps/backend/oilmill/notification_prefs.py. SettingsPage (the preference switches) and the
// NotificationProvider (toasts and the panel's switches) import it; neither keeps its own list.
// Owner from wave E: WP-NOT (§7.5), which adds the staff types of §7.3 here, with
// `roles: STAFF` (from ../capabilities), and nowhere else: SettingsPage and the panel show a
// type only to the roles it names.

// { type, roles? }: without `roles` every role may choose the type.
const TYPES = Object.freeze([
  { type: 'customer.created' },
  { type: 'customer.updated' },
  { type: 'weighing.created' },
  { type: 'weighing.updated' },
  { type: 'queue.created' },
  { type: 'queue.updated' },
].map(Object.freeze))

export const NOTIFICATION_TYPES = Object.freeze(TYPES.map((entry) => entry.type))

// The choice a new account starts with (notification_prefs.DEFAULT_PREFERENCES): the UI uses it
// only when the server sent no preferences and this device kept none.
const DEFAULT_PREFERENCES = Object.freeze({
  superuser: NOTIFICATION_TYPES,
  admin: NOTIFICATION_TYPES,
  office: NOTIFICATION_TYPES,
  tablet: Object.freeze(['customer.created', 'weighing.created', 'weighing.updated']),
  forklift: Object.freeze(['weighing.created', 'weighing.updated']),
  // a viewer cannot open customers: a "new customer" toast would lead nowhere
  viewer: Object.freeze([]),
})

// The types this role may choose, in the list's order.
export function notificationTypesFor(role) {
  return TYPES.filter((entry) => !entry.roles || entry.roles.includes(role)).map((entry) => entry.type)
}

// The types this role starts with, among the ones it may choose.
export function defaultPreferencesFor(role) {
  const allowed = notificationTypesFor(role)
  const defaults = Object.prototype.hasOwnProperty.call(DEFAULT_PREFERENCES, role) ? DEFAULT_PREFERENCES[role] : NOTIFICATION_TYPES
  return defaults.filter((type) => allowed.includes(type))
}

// The label of a type: notification_events.titles.<type with "_" for the first ".">.
export function notificationLabelKey(type) {
  return `notification_events.titles.${type.replace('.', '_')}`
}
