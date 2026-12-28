import { Box, Group, Tooltip } from '@mantine/core'
import { IconAlertTriangle } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { can } from '../../capabilities'
import { formatKg } from '../../lib/format'
import { StatusBadge } from '../../ui'
import { SEVERITY_TONE, codeHelp, codeLabel } from './complianceModel'

// The regulatory warnings of a customer (`compliance-badge-<CODE>`), each explained in a tooltip,
// for can(user, 'compliance.read'). They only inform: the milling start is the one point that
// stops anything (useMillingStartGuard).
//   compliance  [{ code, severity, total_kg?, threshold_kg?, reason? }] of the weighing or partita
//   context     where they are shown: 'weighing', 'queue', 'customer', 'selfuse'
export default function ComplianceBadges({ compliance, user, context = 'queue' }) {
  const { t } = useTranslation()
  if (!can(user, 'compliance.read') || !Array.isArray(compliance) || compliance.length === 0) return null
  return (
    <Group component="span" display="inline-flex" gap={4} wrap="wrap" data-test-subj={`compliance-badges-${context}`}>
      {compliance.filter((code) => code?.code).map((code) => (
        // the span takes the tooltip's ref (StatusBadge does not forward one) and the keyboard focus
        <Tooltip key={code.code} label={codeHelp(t, code, formatKg) || codeLabel(t, code)} multiline maw={320}>
          <Box component="span" tabIndex={0} display="inline-flex">
            <StatusBadge
              tone={SEVERITY_TONE[code.severity] ?? 'neutral'}
              leftSection={code.severity === 'danger' ? <IconAlertTriangle size={12} aria-hidden /> : undefined}
              data-test-subj={`compliance-badge-${code.code}`}
            >
              {codeLabel(t, code)}
            </StatusBadge>
          </Box>
        </Tooltip>
      ))}
    </Group>
  )
}
