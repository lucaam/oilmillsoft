// Role groups and capabilities of the UI: the same groups as apps/backend/oilmill/permissions.py
// (superuser ⊇ admin ⊇ office) and the role rules of the services. The server enforces them;
// the UI asks can(user, capability) to hide what a role cannot do, instead of listing roles.
// routes.jsx re-exports CAPABILITIES and can. Pages and features import them from here: this
// module imports nothing, so it never joins the routes -> pages import cycle.
export const ADMINS = Object.freeze(['superuser', 'admin'])
export const STAFF = Object.freeze([...ADMINS, 'office'])
export const QUEUE_OPERATORS = Object.freeze([...STAFF, 'tablet'])
export const INTAKE = Object.freeze([...STAFF, 'forklift'])
export const ALL_ROLES = Object.freeze([...STAFF, 'tablet', 'forklift', 'viewer'])

export const CAPABILITIES = Object.freeze({
  // docs/specs/fase-2-ux-offline.md (WP0)
  'queue.manage': QUEUE_OPERATORS, // transitions, enqueue, liters
  'queue.notify_customer': STAFF, // email/SMS to the customer (also the F8 notices)
  'weighings.manage': INTAKE, // create, assign, validate
  'weighings.price': STAFF, // prices, deletions, QR link reissue
  'weighings.edit_validated': ADMINS, // edit or delete a validated (billed) weighing
  'weighings.invalidate': STAFF, // after 15 minutes the server asks for ADMINS
  'customers.manage': STAFF, // registry (also the F8 consent)
  'revenue.reprice': ADMINS,
  'users.manage_superusers': Object.freeze(['superuser']),
  'settings.operational': ADMINS, // the mill section of SettingsPage (app-settings)
  'offline.customer_ops': STAFF, // customers created or edited offline (§3.1)
  // docs/specs/fase-2-funzioni-competitor.md (WP0-FE)
  'price_list.write': ADMINS,
  'charges.reopen': ADMINS,
  'cultivars.write': ADMINS,
  'notice_templates.write': ADMINS,
  'charges.edit': STAFF,
  'delivery.record': STAFF,
  'campaign_stats.read': STAFF,
  'receipt.print': INTAKE,
  'provenance.edit': INTAKE, // the server narrows it by the weighing's state (F2)
  // docs/specs/fase-2-pagamenti-e-limiti.md §2.9: amounts and credits for STAFF only (never
  // the tablet, the forklift or the viewer)
  'credits.read': STAFF,
  'payments.write': STAFF,
  'credits.remind': STAFF,
  'payments.void': ADMINS,
  'thresholds.write': Object.freeze(['superuser']), // GET ADMINS, PATCH superuser (§2.3, §2.9)
})

export function can(user, capability) {
  const roles = CAPABILITIES[capability]
  if (!roles) {
    if (import.meta.env.DEV) console.warn(`can(): unknown capability "${capability}"`)
    return false
  }
  return roles.includes(user?.role)
}
