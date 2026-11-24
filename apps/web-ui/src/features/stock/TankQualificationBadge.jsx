import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiFlexGroup, EuiFlexItem, EuiToolTip } from '@elastic/eui'

// The qualification of the oil in a tank (F2 provenance: BIO, DOP/IGP and its name, or
// conventional), from `tank.origins` of GET /storage-tanks/, and the mix that gave it to the whole
// tank (`tank.mixed_origin`: {movement_id}, domain review B5: after a confirmed mix of oil of
// different provenance the tank keeps only what every oil shares). Owner: F6+ADM-2.
//   <TankQualificationBadge tank compact />: nothing for an empty tank (no origins);
//   `stock-qualification-<tankId>`, a badge per origin `stock-qualification-origin`, and
//   `stock-qualification-mixed` for a mix.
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

export default function TankQualificationBadge({ tank }) {
  const { t } = useTranslation()
  const origins = Array.isArray(tank?.origins) ? tank.origins : []
  if (origins.length === 0) return null
  const mixed = tank?.mixed_origin ?? null
  return (
    <EuiFlexGroup gutterSize="xs" wrap responsive={false} data-test-subj={`stock-qualification-${tank.id}`}>
      {origins.map((origin) => {
        const label = originLabel(t, origin)
        const special = Boolean(origin?.is_organic || origin?.certification)
        return (
          <EuiFlexItem grow={false} key={label}>
            <EuiBadge color={special ? 'success' : 'hollow'} data-test-subj="stock-qualification-origin">{label}</EuiBadge>
          </EuiFlexItem>
        )
      })}
      {mixed && (
        <EuiFlexItem grow={false}>
          <EuiToolTip content={t('stock.qualification.mixed_help', { id: mixed.movement_id })}>
            <EuiBadge color="warning" iconType="merge" tabIndex={0} data-test-subj="stock-qualification-mixed">
              {t('stock.qualification.mixed')}
            </EuiBadge>
          </EuiToolTip>
        </EuiFlexItem>
      )}
    </EuiFlexGroup>
  )
}
