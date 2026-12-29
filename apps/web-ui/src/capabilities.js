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

// The two closed groups a configurable `*_roles` field of AdminPolicy may name
// (docs/specs/amministrazione-sian-pacchetti.md §1.3; on the server permissions.policy_roles).
export const POLICY_GROUPS = Object.freeze({ admins: ADMINS, staff: STAFF })
// The group of each policy field while `user.policy_roles` does not name a valid one (an
// older /auth/state/, the offline session snapshot): the field's db_default.
export const POLICY_DEFAULTS = Object.freeze({
  oil_correction_roles: 'admins', // ADM-1 §3.2
  stock_adjustment_roles: 'admins', // F6+ADM-2 §4.2
  reconciliation_close_roles: 'admins', // WP-PAG+ADM-5 §5.2
  sian_confirm_roles: 'admins', // ADM-4 §9.2
  // docs/specs/parere-ondata-h.md H0-7: voiding a payment to a supplier (WH-P §1.2 point 10)
  // and a counter sale (WH-R §5.2 point 6)
  supplier_payment_void_roles: 'admins',
  retail_void_roles: 'admins',
})
const policy = (field) => Object.freeze({ policy: field })

export const CAPABILITIES = Object.freeze({
  // docs/specs/fase-2-ux-offline.md (WP0)
  'queue.manage': QUEUE_OPERATORS, // transitions, enqueue, liters
  'queue.notify_customer': STAFF, // email/SMS to the customer (also the F8 notices)
  'weighings.manage': INTAKE, // create, assign, validate
  'weighings.price': STAFF, // prices, deletions, QR link reissue
  'weighings.edit_validated': ADMINS, // edit or delete a validated (billed) weighing
  'weighings.invalidate': STAFF, // after 15 minutes the server asks for ADMINS
  'customers.manage': STAFF, // registry (also the F8 consent)
  'customers.merge': ADMINS, // POST /customers/{id}/merge/ (OPS-B)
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
  'thresholds.create': ADMINS, // POST /regulatory-thresholds/, a past date with a reason (domain review A12)
  // docs/specs/amministrazione-sian-pacchetti.md (E0). A `{ policy }` capability follows the
  // AdminPolicy field it names: `admins` or `staff`, from user.policy_roles.
  // ADM-1 §3.4
  'compliance.read': STAFF,
  'compliance.write': STAFF,
  'compliance.policy': ADMINS,
  'oil.correct': policy('oil_correction_roles'),
  'customer_document.edit': INTAKE, // the server narrows it by the weighing's state (as F2)
  // F6+ADM-2 §4.4
  'stock.read': STAFF,
  'stock.move': STAFF,
  'stock.adjust': policy('stock_adjustment_roles'),
  'milling.destination': QUEUE_OPERATORS,
  'stock.admin': ADMINS, // retiring a tank, the stock policy (both ADMINS on the server)
  // WP-PAG+ADM-5 §5.4
  'fiscal_documents.write': STAFF,
  'fiscal_documents.void': ADMINS,
  'reconciliation.read': STAFF,
  'reconciliation.close': policy('reconciliation_close_roles'),
  'credits.agree_due': ADMINS, // PATCH /credits/{id}/: an agreed due date with its note
  'credits.policy': ADMINS, // PATCH /admin-policy/credits/
  'reconciliation.scan': ADMINS, // POST /reconciliation/scan/
  // review of wave E, C3: POST /fiscal-documents/{id}/confirm/ (an "other" document of subtype other)
  'fiscal_documents.confirm': ADMINS,
  // WP-NOT §7.4 (also the `staff` websocket of the NotificationProvider)
  'staff_alerts.read': STAFF,
  'notifications.policy': ADMINS, // PATCH /admin-policy/notifications/
  'notifications.push': Object.freeze([...STAFF, 'tablet', 'forklift']), // web push on this device: never the viewer
  // review of wave E, D1: PUT /customers/{id}/reminders-opt-out/
  'reminders.opt_out': STAFF,
  // docs/specs/amministrazione-sian-pacchetti.md (F0). Reversing a TL, the by-product adjustments
  // and their reversals follow the stock_adjustment_roles policy: 'stock.adjust'.
  // ADM-3 §8.4
  'bottling.read': STAFF,
  'bottling.write': STAFF, // requests, TL (lots), closing and cancelling a request
  'ddt.issue': STAFF, // issuing and printing a DDT
  'ddt.void': ADMINS,
  'formats.write': ADMINS, // POST, PATCH, DELETE /packaging-formats/
  'bottling.policy': ADMINS, // PATCH /admin-policy/bottling/
  // ADM-4 §9.4
  'sian.read': STAFF, // the registry, the deadlines of the dashboard
  'sian.edit': STAFF, // document and notes of a draft, the customer's SIAN subject code
  // confirm, unconfirm, discard, rettifica, manual; generate, download, upload and the outcome of
  // a submission (reading the submissions is sian.read)
  'sian.confirm': policy('sian_confirm_roles'),
  'sian.codes': Object.freeze(['superuser']), // PATCH /sian/codes/{id}/
  'sian.rebuild': ADMINS, // POST /sian/operations/rebuild/
  'sian.policy': ADMINS, // PATCH /admin-policy/sian/
  // fix round of wave F (A1): classifying the oil is sian.edit (POST /sian/classifications/, STAFF);
  // reversing a classification is the administrators' (POST /sian/classifications/{id}/reverse/)
  'sian.classify_reverse': ADMINS,
  // ADM-6 §10.4
  'byproducts.read': STAFF,
  'byproducts.write': STAFF, // production and sales
  'byproducts.void': ADMINS, // voiding a sale
  'byproducts.classify': ADMINS, // the articles and their classification (art. 184-bis)
  // docs/specs/parere-ondata-g.md (G0-7), with the PATCH of each new policy section (G0-3): the
  // registers are the STAFF's, voids and policies the ADMINS'.
  // WG-Q §1: samples, analyses, laboratories and panels, temperature readings, the tank sign
  'quality.read': STAFF,
  'quality.write': STAFF,
  'quality.policy': ADMINS, // PATCH /admin-policy/quality/
  // WG-S §2: the pomace register (production, exits, inventory), the vegetation water and its
  // containers; the spreading plan (parcels, notices, events)
  'byproducts.pomace': STAFF,
  'spreading.write': STAFF,
  'spreading.policy': ADMINS, // PATCH /admin-policy/spreading/
  // WG-F §3: generating and sending an e-invoice, importing its SdI receipts; the void
  'einvoice.issue': STAFF,
  'einvoice.void': ADMINS,
  // an invoice of partite already certified by another document (`override_reason`, §3.7), a
  // void or a return of the cash register (`rt_original_id`): fields_require(ADMINS, ...)
  'einvoice.override': ADMINS,
  'einvoicing.policy': ADMINS, // PATCH /admin-policy/einvoicing/
  // WG-H §4: the entries of the registers, the non-conformities, the compliance documents
  'haccp.write': STAFF,
  'haccp.policy': ADMINS, // PATCH /admin-policy/haccp/, the registers' activation, the retention report
  'haccp.training': ADMINS, // the training certificates: they name a person (haccp/training/)
  // docs/specs/parere-ondata-h.md (H0-8), with the PATCH of each new policy section (H0-7) and
  // the two new `*_roles` fields of AdminPolicy (H0-7 ROLE_FIELDS)
  // WH-P §1: contracts, olive intakes, bulk oil purchases and sales, supplier documents; the
  // payments to the suppliers (WH-C pays the members' advances and balances with them too)
  'purchases.write': STAFF,
  'purchases.prices': ADMINS, // contracts, prices, approving the valuation of an intake
  'supplier_payments.write': STAFF,
  'supplier_payments.void': policy('supplier_payment_void_roles'),
  'own_account.policy': ADMINS, // PATCH of the section own_account
  // WH-C §2: the members' register holds personal and economic data (ADMINS, also to read)
  'cooperative.members': ADMINS,
  'cooperative.settlement': ADMINS, // settlement plans, advances, approval, ristorni
  'cooperative.policy': ADMINS,
  // WH-B §3: the server grants booking.manage to the STAFF and its reads to the tablet too
  // (capability("booking.manage", read=(TABLET,))); booking.read is that read on the UI side
  'booking.read': QUEUE_OPERATORS,
  'booking.manage': STAFF, // calendars, closures, confirming or cancelling a booking
  'booking.checkin': QUEUE_OPERATORS, // the check-in: the booking becomes a partita
  'booking.policy': ADMINS,
  // WH-E §4: the label data of the articles, the texts, the templates; the prints
  'labels.write': STAFF,
  'labels.print': STAFF,
  'labels.policy': ADMINS,
  // WH-R §5: the counter sale with the cash register (RT); voids and returns follow the policy
  'retail.sell': STAFF,
  'retail.void': policy('retail_void_roles'),
  'retail.policy': ADMINS,
  // WH-I §6 (optional, read-only): readings and the devices
  'plant.read': STAFF,
  'plant.devices': ADMINS,
  'plant.policy': ADMINS,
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
