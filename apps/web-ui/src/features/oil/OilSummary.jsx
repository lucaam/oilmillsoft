import { useTranslation } from 'react-i18next'
import { EuiText } from '@elastic/eui'
import { formatLiters } from '../../lib/format'
import { oilYieldText } from './oilYield'

// The oil recorded for a partita (docs/specs/fase-2-funzioni-competitor.md F1 and §5.5): on the
// queue card, inside the page's `queue-batch-oil` row. Owner: WP-OLIO.
// Contract: { ticket, batch }. WP-OLIO shows kg, liters and yield %, plus the low-yield badge
// (`oil-yield-below`).
// Today (WP0): liters and L/kg yield, exactly the card before Phase 2.
export default function OilSummary({ ticket, batch }) {
  const { t } = useTranslation()
  if (!batch) return null
  const yieldText = oilYieldText(t, batch.oil_liters, ticket, batch)
  return (
    <EuiText size="s">
      <strong>{formatLiters(batch.oil_liters)}</strong>
      {yieldText && <EuiText size="xs" color="subdued" component="span"> · {yieldText}</EuiText>}
    </EuiText>
  )
}
