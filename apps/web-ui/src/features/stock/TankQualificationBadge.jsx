import { useTranslation } from 'react-i18next'
import { Box, Group, Tooltip } from '@mantine/core'
import { IconArrowsJoin } from '@tabler/icons-react'
import { StatusBadge } from '../../ui'

// The provenance of the oil in a tank (BIO, DOP/IGP and its name, or conventional), from
// `tank.origins` of GET /storage-tanks/. After a confirmed mix of oil of different provenance
// the tank keeps only what every oil shares (`tank.mixed_origin`: the movement of the mix).
export function originLabel(t, origin) {
  const parts = []
  if (origin?.is_organic) parts.push(t('stock.qualification.organic'))
  const certification = String(origin?.certification || '').trim()
  if (certification) {
    const name = String(origin?.certification_name || '').trim()
    parts.push([certification.toUpperCase(), name].filter(Boolean).join(' '))
  }
  return parts.length ? parts.join(' · ') : t('stock.qualification.conventional')
}

// Nothing for an empty tank (no origins). `compact` (a list of tanks): only BIO, DOP/IGP and the
// mix, not "Convenzionale" on every row.
const isSpecial = (origin) => Boolean(origin?.is_organic || origin?.certification)

export default function TankQualificationBadge({ tank, compact = false }) {
  const { t } = useTranslation()
  const all = Array.isArray(tank?.origins) ? tank.origins : []
  const mixed = tank?.mixed_origin ?? null
  const origins = compact ? all.filter(isSpecial) : all
  if (all.length === 0 || (origins.length === 0 && !mixed)) return null
  return (
    <Group gap={4} wrap="wrap" data-test-subj={`stock-qualification-${tank.id}`}>
      {origins.map((origin) => {
        const label = originLabel(t, origin)
        const special = isSpecial(origin)
        return (
          <StatusBadge key={label} tone={special ? 'success' : 'neutral'} variant={special ? 'light' : 'outline'} data-test-subj="stock-qualification-origin">
            {label}
          </StatusBadge>
        )
      })}
      {mixed && (
        <Tooltip label={t('stock.qualification.mixed_help', { id: mixed.movement_id })}>
          <Box component="span" display="inline-flex" tabIndex={0}>
            <StatusBadge tone="warning" leftSection={<IconArrowsJoin size={12} />} data-test-subj="stock-qualification-mixed">
              {t('stock.qualification.mixed')}
            </StatusBadge>
          </Box>
        </Tooltip>
      )}
    </Group>
  )
}
