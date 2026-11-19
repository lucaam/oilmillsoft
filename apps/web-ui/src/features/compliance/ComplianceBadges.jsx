import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiToolTip } from '@elastic/eui'
import { can } from '../../capabilities'
import { formatKg } from '../../lib/format'
import { SEVERITY_COLOR, codeHelp, codeLabel } from './complianceModel'

// Regulatory warnings of a customer (docs/specs/amministrazione-sian-pacchetti.md §3.3 and §3.5):
// `compliance-badge-<CODE>`, e.g. FASCICOLO_REQUIRED (danger), FASCICOLO_NEAR_LIMIT (warning) or
// COMPLIANCE_PROFILE_MISSING (hollow), each with its explanation in an EuiToolTip. Owner: ADM-1.
// Contract: { compliance, user, context }
//   compliance  `compliance` [{ code, severity, total_kg?, threshold_kg?, reason? }] of the
//               weighing or partita serializer (STAFF only: the server omits it for the others)
//   context     'weighing' (customer cell of a weighing row) or 'queue' (customer of a card)
// Inline: EuiBadges or null. Only for can(user, 'compliance.read'). The badges only inform: the
// one point that stops anything is the start of the milling (useMillingStartGuard).
export default function ComplianceBadges({ compliance, user, context = 'queue' }) {
  const { t } = useTranslation()
  if (!can(user, 'compliance.read') || !Array.isArray(compliance) || compliance.length === 0) return null
  return (
    <span css={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }} data-test-subj={`compliance-badges-${context}`}>
      {compliance.filter((code) => code?.code).map((code) => (
        <EuiToolTip key={code.code} content={codeHelp(t, code, formatKg) || codeLabel(t, code)}>
          <EuiBadge
            color={SEVERITY_COLOR[code.severity] ?? 'hollow'}
            iconType={code.severity === 'danger' ? 'alert' : undefined}
            tabIndex={0}
            data-test-subj={`compliance-badge-${code.code}`}
          >
            {codeLabel(t, code)}
          </EuiBadge>
        </EuiToolTip>
      ))}
    </span>
  )
}
