import { useTranslation } from 'react-i18next'
import { EuiBadge } from '@elastic/eui'

// Organic and DOP/IGP badges (`prov-badge-organic`, `prov-badge-cert`) on the queue cards, next
// to the status badge, and in the suggestions' description (docs/specs/fase-2-funzioni-
// competitor.md F2 and §5.5). Owner: WP-PROV.
// Contract: { provenance }, shaped like `ticket.provenance` ({is_organic, certification,
// certification_name, cultivars[]}) or `suggestion.group` ({is_organic, certification,
// certification_name}); inline EuiBadges, or null for conventional, uncertified olives: what
// the operator must mill separately stands out. `showCultivars` (weighings list): the cultivar
// names too.
export function ProvenanceBadgeList({ provenance, showCultivars = false, cultivars }) {
  const { t } = useTranslation()
  if (!provenance) return null
  const certification = (provenance.certification || '').toLowerCase()
  const names = showCultivars ? (cultivars ?? provenance.cultivars ?? (provenance.cultivar ? [provenance.cultivar] : [])) : []
  if (!provenance.is_organic && !certification && names.length === 0) return null
  const certLabel = certification ? t(`provenance.cert_${certification}`, { defaultValue: certification.toUpperCase() }) : ''
  return (
    <span css={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }} data-test-subj="prov-badges">
      {provenance.is_organic && (
        <EuiBadge color="success" iconType="leaf" data-test-subj="prov-badge-organic" title={t('provenance.organic_title')}>
          {t('provenance.badge_organic')}
        </EuiBadge>
      )}
      {certification && (
        <EuiBadge color="accent" data-test-subj="prov-badge-cert" title={provenance.certification_name || certLabel}>
          {provenance.certification_name ? `${certLabel} ${provenance.certification_name}` : certLabel}
        </EuiBadge>
      )}
      {names.map((name) => (
        <EuiBadge key={name} color="hollow" data-test-subj="prov-badge-cultivar">{name}</EuiBadge>
      ))}
    </span>
  )
}

export default function QueueProvenanceBadges({ provenance }) {
  return <ProvenanceBadgeList provenance={provenance} />
}
