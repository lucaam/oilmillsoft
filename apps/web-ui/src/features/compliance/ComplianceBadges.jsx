// Regulatory warnings of a customer (docs/specs/fase-2-pagamenti-e-limiti.md §1.2 R1, §1.4,
// §2.8): `compliance-badge-<code>`, e.g. FASCICOLO_REQUIRED (danger) or FASCICOLO_NEAR_LIMIT
// (warning). Owner: WP-LIM.
// Contract: { compliance, user, context }
//   compliance  `compliance` [{ code, severity }] of the weighing or partita serializer (STAFF
//               only: the server omits it for the other roles)
//   context     'weighing' (customer cell of a weighing row) or 'queue' (customer of a card)
// Inline: EuiBadges or null; it decides its own visibility (STAFF: there is no compliance
// capability in §2.9, the compliance endpoints are STAFF, like can(user, 'customers.manage')).
// Today (WP0): renders nothing.
export default function ComplianceBadges() {
  return null
}
