import { useTranslation } from 'react-i18next'
import { Box, Text } from '@mantine/core'
import { formatPercent } from '../../lib/format'
import { StatusBadge } from '../../ui'
import { batchYieldPercent, hasOil, kilosText, litersText, oilYieldText } from './oilYield'
import { useOilSettings } from './oilSettings'

// The oil of a partita on the queue cards and in the archive: "52,40 L · 48,00 kg · resa 14,39%",
// the litres per kg under it, and a badge when the yield is under the expected one.
export default function OilSummary({ ticket, batch }) {
  const { t } = useTranslation()
  const { expectedYield } = useOilSettings()
  if (!batch) return null
  if (!hasOil(batch)) {
    return <Text size="sm" c="dimmed" data-test-subj="oil-not-recorded">{t('oil.not_recorded')}</Text>
  }
  const percent = batchYieldPercent(ticket, batch)
  const parts = []
  if (batch.oil_liters != null) parts.push(litersText(batch.oil_liters))
  if (batch.oil_kg != null) parts.push(kilosText(batch.oil_kg))
  if (percent !== null) parts.push(t('oil.yield_percent', { value: formatPercent(percent, 2) }))
  const perKg = oilYieldText(t, batch.oil_liters, ticket, batch)
  const below = expectedYield !== null && percent !== null && percent < expectedYield
  return (
    <Box fz="sm">
      <Text span inherit fw={700} data-test-subj="oil-summary">{parts.join(' · ')}</Text>
      {below && (
        <>
          {' '}
          <StatusBadge tone="warning" data-test-subj="oil-yield-below">{t('oil.yield_below', { value: formatPercent(expectedYield, 2) })}</StatusBadge>
        </>
      )}
      {perKg && <Text size="xs" c="dimmed">{perKg}</Text>}
    </Box>
  )
}
