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

// The two groups a configurable `*_roles` field of AdminPolicy may name (permissions.policy_roles).
export const POLICY_GROUPS = Object.freeze({ admins: ADMINS, staff: STAFF })
// The group of each policy field while `user.policy_roles` does not name a valid one (an
// older /auth/state/, the offline session snapshot): the field's db_default.
export const POLICY_DEFAULTS = Object.freeze({
  oil_correction_roles: 'admins',
  stock_adjustment_roles: 'admins',
  reconciliation_close_roles: 'admins',
  sian_confirm_roles: 'admins',
  supplier_payment_void_roles: 'admins',
  retail_void_roles: 'admins',
})
// A `{ policy }` capability follows the AdminPolicy field it names: `admins` or `staff`, from user.policy_roles.
const policy = (field) => Object.freeze({ policy: field })

export const CAPABILITIES = Object.freeze({
  'queue.manage': QUEUE_OPERATORS, // transitions, enqueue, liters
  'queue.notify_customer': STAFF, // email and SMS to the customer
  'weighings.manage': INTAKE, // create, assign, validate
  'weighings.price': STAFF, // prices, deletions, QR link reissue
  'weighings.edit_validated': ADMINS, // edit or delete a validated (billed) weighing
  'weighings.invalidate': STAFF, // after 15 minutes the server asks for ADMINS
  'customers.manage': STAFF, // registry, and the customer's consent to the notices
  'customers.merge': ADMINS, // POST /customers/{id}/merge/
  'revenue.reprice': ADMINS,
  'users.manage_superusers': Object.freeze(['superuser']),
  'settings.operational': ADMINS, // the mill section of SettingsPage (app-settings)
  'offline.customer_ops': STAFF, // customers created or edited offline
  'price_list.write': ADMINS,
  'charges.reopen': ADMINS,
  'cultivars.write': ADMINS,
  'notice_templates.write': ADMINS,
  'charges.edit': STAFF,
  'delivery.record': STAFF,
  'campaign_stats.read': STAFF,
  'receipt.print': INTAKE,
  'provenance.edit': INTAKE, // the server narrows it by the weighing's state
  // amounts and credits: STAFF only, never the tablet, the forklift or the viewer
  'credits.read': STAFF,
  'payments.write': STAFF,
  'credits.remind': STAFF,
  'payments.void': ADMINS,
  'thresholds.write': Object.freeze(['superuser']), // GET ADMINS, PATCH superuser
  'thresholds.create': ADMINS, // POST /regulatory-thresholds/, a past date with a reason
  'compliance.read': STAFF,
  'compliance.write': STAFF,
  'compliance.policy': ADMINS,
  'oil.correct': policy('oil_correction_roles'),
  'customer_document.edit': INTAKE, // the server narrows it by the weighing's state
  'stock.read': STAFF,
  'stock.move': STAFF,
  'stock.adjust': policy('stock_adjustment_roles'),
  'milling.destination': QUEUE_OPERATORS,
  'stock.admin': ADMINS, // retiring a tank, the stock policy (both ADMINS on the server)
  'fiscal_documents.write': STAFF,
  'fiscal_documents.void': ADMINS,
  'reconciliation.read': STAFF,
  'reconciliation.close': policy('reconciliation_close_roles'),
  'credits.agree_due': ADMINS, // PATCH /credits/{id}/: an agreed due date with its note
  'credits.policy': ADMINS, // PATCH /admin-policy/credits/
  'reconciliation.scan': ADMINS, // POST /reconciliation/scan/
  'fiscal_documents.confirm': ADMINS, // POST /fiscal-documents/{id}/confirm/ (a document of subtype "other")
  'staff_alerts.read': STAFF, // also the `staff` websocket of the NotificationProvider
  'notifications.policy': ADMINS, // PATCH /admin-policy/notifications/
  'notifications.push': Object.freeze([...STAFF, 'tablet', 'forklift']), // web push on this device: never the viewer
  'reminders.opt_out': STAFF, // PUT /customers/{id}/reminders-opt-out/
  // bottling and DDT; reversing a TL, the by-product adjustments and their reversals are 'stock.adjust'
  'bottling.read': STAFF,
  'bottling.write': STAFF, // requests, TL (lots), closing and cancelling a request
  'ddt.issue': STAFF, // issuing and printing a DDT
  'ddt.void': ADMINS,
  'formats.write': ADMINS, // POST, PATCH, DELETE /packaging-formats/
  'bottling.policy': ADMINS, // PATCH /admin-policy/bottling/
  'sian.read': STAFF, // the registry, the deadlines of the dashboard
  'sian.edit': STAFF, // document and notes of a draft, the customer's SIAN subject code
  // confirm, unconfirm, discard, rettifica, manual; generate, download, upload and the outcome of
  // a submission (reading the submissions is sian.read)
  'sian.confirm': policy('sian_confirm_roles'),
  'sian.codes': Object.freeze(['superuser']), // PATCH /sian/codes/{id}/
  'sian.rebuild': ADMINS, // POST /sian/operations/rebuild/
  'sian.policy': ADMINS, // PATCH /admin-policy/sian/
  // classifying the oil is sian.edit; reversing a classification (POST /sian/classifications/{id}/reverse/)
  // is the administrators'
  'sian.classify_reverse': ADMINS,
  'byproducts.read': STAFF,
  'byproducts.write': STAFF, // production and sales
  'byproducts.void': ADMINS, // voiding a sale
  'byproducts.classify': ADMINS, // the articles and their classification (art. 184-bis)
  // quality: samples, analyses, laboratories and panels, temperature readings, the tank sign
  'quality.read': STAFF,
  'quality.write': STAFF,
  'quality.policy': ADMINS, // PATCH /admin-policy/quality/
  // the pomace register (production, exits, inventory), the vegetation water and its
  // containers; the spreading plan (parcels, notices, events)
  'byproducts.pomace': STAFF,
  'spreading.write': STAFF,
  'spreading.policy': ADMINS, // PATCH /admin-policy/spreading/
  // generating and sending an e-invoice, importing its SdI receipts; the void
  'einvoice.issue': STAFF,
  'einvoice.void': ADMINS,
  // an invoice of partite already certified by another document (`override_reason`), a
  // void or a return of the cash register (`rt_original_id`): fields_require(ADMINS, ...)
  'einvoice.override': ADMINS,
  'einvoicing.policy': ADMINS, // PATCH /admin-policy/einvoicing/
  // the entries of the registers, the non-conformities, the compliance documents
  'haccp.write': STAFF,
  'haccp.policy': ADMINS, // PATCH /admin-policy/haccp/, the registers' activation, the retention report
  'haccp.training': ADMINS, // the training certificates: they name a person (haccp/training/)
  // contracts, olive intakes, bulk oil purchases and sales, supplier documents; the payments to
  // the suppliers (also the members' advances and balances)
  'purchases.write': STAFF,
  'purchases.prices': ADMINS, // contracts, prices, approving the valuation of an intake
  'supplier_payments.write': STAFF,
  'supplier_payments.void': policy('supplier_payment_void_roles'),
  'own_account.policy': ADMINS, // PATCH of the section own_account
  // the members' register holds personal and economic data (ADMINS, also to read)
  'cooperative.members': ADMINS,
  'cooperative.settlement': ADMINS, // settlement plans, advances, approval, ristorni
  'cooperative.policy': ADMINS,
  // the server grants booking.manage to the STAFF and its reads to the tablet too
  // (capability("booking.manage", read=(TABLET,))); booking.read is that read on the UI side
  'booking.read': QUEUE_OPERATORS,
  'booking.manage': STAFF, // calendars, closures, confirming or cancelling a booking
  'booking.checkin': QUEUE_OPERATORS, // the check-in: the booking becomes a partita
  'booking.policy': ADMINS,
  // the label data of the articles, the texts, the templates; the prints
  'labels.write': STAFF,
  'labels.print': STAFF,
  'labels.policy': ADMINS,
  // the counter sale with the cash register (RT); voids and returns follow the policy
  'retail.sell': STAFF,
  'retail.void': policy('retail_void_roles'),
  'retail.policy': ADMINS,
  // the plant (optional, read-only): readings and the devices
  'plant.read': STAFF,
  'plant.devices': ADMINS,
  'plant.policy': ADMINS,
  // the SIAN four eyes turned off: PATCH /admin-policy/sian/ answers 403 superuser_required to anyone else
  'sian.four_eyes_off': Object.freeze(['superuser']),
})

// own keys only: a name such as "constructor" is no capability and no group
const own = (object, key) => (typeof key === 'string' && Object.prototype.hasOwnProperty.call(object, key) ? object[key] : undefined)

// The roles a capability grants to this user: its list, or the group its policy field names.
function rolesFor(user, grant) {
  if (Array.isArray(grant)) return grant
  return own(POLICY_GROUPS, user?.policy_roles?.[grant.policy])
    ?? POLICY_GROUPS[own(POLICY_DEFAULTS, grant.policy) ?? 'admins']
}

export function can(user, capability) {
  const grant = own(CAPABILITIES, capability)
  if (!grant) {
    if (import.meta.env.DEV) console.warn(`can(): unknown capability "${capability}"`)
    return false
  }
  return rolesFor(user, grant).includes(user?.role)
}
