// The SIAN deadlines on the dashboard (docs/specs/amministrazione-sian-pacchetti.md §9.3
// "Scadenzario", §9.5): GET /sian/deadlines/ -> { due_soon, overdue }, as the EuiStat
// `sian-deadlines-due-soon` and `sian-deadlines-overdue`, with the link to the registry
// (/sian_registry, the route `sian_registry`: a literal path as in features/notifications/
// staffEvents.js, since importing routes.jsx from a feature is a cycle). Owner: ADM-4.
// Contract: { user }
//   mounted by Dashboard.jsx for can(user, 'sian.read') only, after the metrics and the
//   devices; it brings its own leading EuiSpacer (size m), so that null leaves the dashboard as
//   it is. Its own loading and error states (a failed read is never "no deadline"), reloaded on
//   onDataChanged(['sian.']) and after a resync; it does not follow the dashboard's period.
// Today (F0): renders nothing.
export default function SianDeadlinesPanel() {
  return null
}
