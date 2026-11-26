import { describe, expect, it, vi } from 'vitest'
import { CAPABILITIES, POLICY_DEFAULTS, POLICY_GROUPS, can } from '../capabilities'
import capabilitiesSource from '../capabilities.js?raw'

const ROLES = ['superuser', 'admin', 'office', 'tablet', 'forklift', 'viewer']
const as = (role, extra = {}) => ({ role, username: `e2e.${role}`, ...extra })

// The same groups as apps/backend/oilmill/permissions.py and the rules of the services.
const ADMINS = ['superuser', 'admin']
const STAFF = [...ADMINS, 'office']
const QUEUE_OPERATORS = [...STAFF, 'tablet']
const INTAKE = [...STAFF, 'forklift']
const EXPECTED = {
  'queue.manage': QUEUE_OPERATORS,
  'queue.notify_customer': STAFF,
  'weighings.manage': INTAKE,
  'weighings.price': STAFF,
  'weighings.edit_validated': ADMINS,
  'weighings.invalidate': STAFF,
  'customers.manage': STAFF,
  'revenue.reprice': ADMINS,
  'users.manage_superusers': ['superuser'],
  'settings.operational': ADMINS,
  'offline.customer_ops': STAFF,
  'price_list.write': ADMINS,
  'charges.reopen': ADMINS,
  'cultivars.write': ADMINS,
  'notice_templates.write': ADMINS,
  'charges.edit': STAFF,
  'delivery.record': STAFF,
  'campaign_stats.read': STAFF,
  'receipt.print': INTAKE,
  'provenance.edit': INTAKE,
  // fase-2-pagamenti-e-limiti.md §2.9
  'credits.read': STAFF,
  'payments.write': STAFF,
  'credits.remind': STAFF,
  'payments.void': ADMINS,
  'thresholds.write': ['superuser'], // PATCH /regulatory-thresholds/: superuser (§2.3, §2.9)
  'thresholds.create': ADMINS, // POST /regulatory-thresholds/ (domain review A12)
  // amministrazione-sian-pacchetti.md §3.4 (ADM-1)
  'compliance.read': STAFF,
  'compliance.write': STAFF,
  'compliance.policy': ADMINS,
  'customer_document.edit': INTAKE,
  // §4.4 (F6+ADM-2)
  'stock.read': STAFF,
  'stock.move': STAFF,
  'milling.destination': QUEUE_OPERATORS,
  'stock.admin': ADMINS,
  // §5.4 (WP-PAG+ADM-5)
  'fiscal_documents.write': STAFF,
  'fiscal_documents.void': ADMINS,
  'reconciliation.read': STAFF,
  'credits.agree_due': ADMINS,
  'credits.policy': ADMINS,
  'reconciliation.scan': ADMINS,
  // §7.4 (WP-NOT)
  'staff_alerts.read': STAFF,
  'notifications.policy': ADMINS, // PATCH /admin-policy/notifications/
  // review of wave E (amministrazione-revisione-ondata-e.md): C3 confirm an "other" document,
  // D1 the customer's objection to the reminders (permissions of views/credits.py and reminders.py)
  'fiscal_documents.confirm': ADMINS,
  'reminders.opt_out': STAFF,
  // wave F (F0): §8.4 (ADM-3), with the PATCH of its policy section
  'bottling.read': STAFF,
  'bottling.write': STAFF,
  'ddt.issue': STAFF,
  'ddt.void': ADMINS,
  'formats.write': ADMINS,
  'bottling.policy': ADMINS,
  // §9.4 (ADM-4)
  'sian.read': STAFF,
  'sian.edit': STAFF,
  'sian.codes': ['superuser'], // PATCH /sian/codes/{id}/
  'sian.rebuild': ADMINS,
  'sian.policy': ADMINS,
  'sian.classify_reverse': ADMINS, // POST /sian/classifications/{id}/reverse/ (fix round of wave F, A1)
  // §10.4 (ADM-6)
  'byproducts.read': STAFF,
  'byproducts.write': STAFF,
  'byproducts.void': ADMINS,
  'byproducts.classify': ADMINS,
  // wave G (parere-ondata-g.md §0 G0-7), with the PATCH of its policy sections (G0-3)
  'quality.read': STAFF, // WG-Q §1
  'quality.write': STAFF,
  'quality.policy': ADMINS,
  'byproducts.pomace': STAFF, // WG-S §2
  'spreading.write': STAFF,
  'spreading.policy': ADMINS,
  'einvoice.issue': STAFF, // WG-F §3
  'einvoice.void': ADMINS,
  'einvoice.override': ADMINS, // override_reason, rt_original_id
  'einvoicing.policy': ADMINS,
  'haccp.write': STAFF, // WG-H §4
  'haccp.policy': ADMINS,
  'haccp.training': ADMINS, // the training certificates name a person
}
// The capabilities that follow a `*_roles` field of AdminPolicy (§1.3), with its default.
const POLICY = {
  'oil.correct': 'oil_correction_roles',
  'stock.adjust': 'stock_adjustment_roles',
  'reconciliation.close': 'reconciliation_close_roles',
  'sian.confirm': 'sian_confirm_roles', // ADM-4 §9.2
}

describe('capabilities', () => {
  it('declares exactly the capabilities of UX WP0, WP0-FE, the payments spec and waves E, F and G', () => {
    expect(Object.keys(CAPABILITIES).sort()).toEqual([...Object.keys(EXPECTED), ...Object.keys(POLICY)].sort())
  })

  it('is a module that imports nothing (pages and features import it: no routes cycle)', () => {
    expect(capabilitiesSource).not.toMatch(/^\s*import\s/m)
  })

  it.each(Object.entries(EXPECTED))('%s is granted to %j only', (capability, roles) => {
    expect(ROLES.filter((role) => can(as(role), capability))).toEqual(roles)
  })

  it('denies anonymous users, unknown roles and unknown capabilities', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(can(null, 'queue.manage')).toBe(false)
    expect(can({}, 'queue.manage')).toBe(false)
    expect(can(as('guest'), 'queue.manage')).toBe(false)
    expect(can(as('superuser'), 'queue.manag')).toBe(false)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('queue.manag'))
    // inherited names are no capability (they used to reach Object.prototype)
    expect(can(as('superuser'), 'constructor')).toBe(false)
    expect(can(as('superuser'), 'toString')).toBe(false)
    warn.mockRestore()
  })

  it('cannot be widened at runtime', () => {
    expect(() => { CAPABILITIES['price_list.write'].push('office') }).toThrow(TypeError)
    expect(() => { CAPABILITIES['oil.correct'].policy = 'other' }).toThrow(TypeError)
    expect(() => { POLICY_GROUPS.admins.push('office') }).toThrow(TypeError)
    expect(can(as('office'), 'price_list.write')).toBe(false)
  })
})

describe('policy capabilities (amministrazione-sian-pacchetti.md §1.3)', () => {
  it.each(Object.entries(POLICY))('%s names %s, an administrators field by default', (capability, field) => {
    expect(CAPABILITIES[capability]).toEqual({ policy: field })
    expect(POLICY_DEFAULTS[field]).toBe('admins')
  })

  it.each(Object.entries(POLICY))('%s follows user.policy_roles.%s', (capability, field) => {
    const granted = (value) => ROLES.filter((role) => can(as(role, { policy_roles: { [field]: value } }), capability))
    expect(granted('admins')).toEqual(ADMINS)
    expect(granted('staff')).toEqual(STAFF)
  })

  it.each(Object.entries(POLICY))('%s falls back to the default without a valid policy_roles', (capability, field) => {
    const granted = (extra) => ROLES.filter((role) => can(as(role, extra), capability))
    expect(granted({})).toEqual(ADMINS) // /auth/state/ without the field
    expect(granted({ policy_roles: null })).toEqual(ADMINS)
    expect(granted({ policy_roles: {} })).toEqual(ADMINS)
    expect(granted({ policy_roles: { [field]: 'everybody' } })).toEqual(ADMINS)
    expect(granted({ policy_roles: { [field]: 'constructor' } })).toEqual(ADMINS)
    expect(granted({ policy_roles: { [field]: ['office'] } })).toEqual(ADMINS)
  })

  it('reads each field on its own: one policy opened to the office leaves the others closed', () => {
    const office = as('office', { policy_roles: { oil_correction_roles: 'staff', stock_adjustment_roles: 'admins' } })
    expect(can(office, 'oil.correct')).toBe(true)
    expect(can(office, 'stock.adjust')).toBe(false)
    expect(can(office, 'reconciliation.close')).toBe(false)
    expect(can(office, 'sian.confirm')).toBe(false)
    // the SIAN confirmation opened to the office opens nothing else (F0)
    const sianOffice = as('office', { policy_roles: { sian_confirm_roles: 'staff' } })
    expect(Object.keys(POLICY).filter((capability) => can(sianOffice, capability))).toEqual(['sian.confirm'])
  })

  it('never opens a policy capability to the tablet, the forklift or the viewer', () => {
    const everything = Object.fromEntries(Object.values(POLICY).map((field) => [field, 'staff']))
    for (const role of ['tablet', 'forklift', 'viewer']) {
      for (const capability of Object.keys(POLICY)) {
        expect(can(as(role, { policy_roles: everything }), capability)).toBe(false)
      }
    }
  })
})
