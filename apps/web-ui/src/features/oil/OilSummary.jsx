import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiText } from '@elastic/eui'
import { batchYieldPercent, hasOil, kilosText, litersText, oilYieldText, percentText } from './oilYield'
import { useOilSettings } from './oilSettings'

// The oil recorded for a partita (docs/specs/fase-2-funzioni-competitor.md F1 and §5.5): on the
// "Pronte" cards inside `queue-batch-oil`, and in the archive. Owner: WP-OLIO.
// Contract: { ticket, batch }: "52,40 L · 48,00 kg · resa 14,39 %" with the litres per kg under
// it, and the `oil-yield-below` badge when the yield is under the expected one (the setting
// comes with /app-settings/ to every queue operator, the tablet included).
// A batch without oil says so (`oil-not-recorded`).
export default function OilSummary({ ticket, batch }) {
  const { t } = useTranslation()
  const { expectedYield } = useOilSettings()
  if (!batch) return null
  if (!hasOil(batch)) {
    return <EuiText size="s" color="subdued" data-test-subj="oil-not-recorded">{t('oil.not_recorded')}</EuiText>
  }
  const percent = batchYieldPercent(ticket, batch)
  const parts = []
  if (batch.oil_liters != null) parts.push(litersText(batch.oil_liters))
  if (batch.oil_kg != null) parts.push(kilosText(batch.oil_kg))
  if (percent !== null) parts.push(t('oil.yield_percent', { value: percentText(percent) }))
  const perKg = oilYieldText(t, batch.oil_liters, ticket, batch)
  const below = expectedYield !== null && percent !== null && percent < expectedYield
  return (
    <EuiText size="s">
      <strong data-test-subj="oil-summary">{parts.join(' · ')}</strong>
      {below && (
        <>
          {' '}
          <EuiBadge color="warning" data-test-subj="oil-yield-below">{t('oil.yield_below', { value: percentText(expectedYield) })}</EuiBadge>
        </>
      )}
      {perKg && <EuiText size="xs" color="subdued">{perKg}</EuiText>}
    </EuiText>
  )
}
