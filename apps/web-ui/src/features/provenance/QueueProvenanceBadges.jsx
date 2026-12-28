import { useTranslation } from 'react-i18next'
import { Group } from '@mantine/core'
import { IconLeaf } from '@tabler/icons-react'
import { StatusBadge } from '../../ui'

// Organic and DOP/IGP badges: what has to be milled separately stands out. `provenance` is a
// partita's (`ticket.provenance`) or a suggestion group's; nothing for conventional olives.
// `showCultivars` (the weighings list) adds the cultivar names.
export function ProvenanceBadgeList({ provenance, showCultivars = false, cultivars }) {
  const { t } = useTranslation()
  if (!provenance) return null
  const certification = (provenance.certification || '').toLowerCase()
  const names = showCultivars ? (cultivars ?? provenance.cultivars ?? (provenance.cultivar ? [provenance.cultivar] : [])) : []
  if (!provenance.is_organic && !certification && names.length === 0) return null
  const certLabel = certification ? t(`provenance.cert_${certification}`, { defaultValue: certification.toUpperCase() }) : ''
  return (
    <Group component="span" display="inline-flex" gap={4} wrap="wrap" data-test-subj="prov-badges">
      {provenance.is_organic && (
        <StatusBadge tone="success" leftSection={<IconLeaf size={12} />} title={t('provenance.organic_title')} data-test-subj="prov-badge-organic">
          {t('provenance.badge_organic')}
        </StatusBadge>
      )}
      {certification && (
        <StatusBadge tone="secondary" title={provenance.certification_name || certLabel} data-test-subj="prov-badge-cert">
          {provenance.certification_name ? `${certLabel} ${provenance.certification_name}` : certLabel}
        </StatusBadge>
      )}
      {names.map((name) => (
        <StatusBadge key={name} tone="neutral" variant="outline" data-test-subj="prov-badge-cultivar">{name}</StatusBadge>
      ))}
    </Group>
  )
}

export default function QueueProvenanceBadges({ provenance }) {
  return <ProvenanceBadgeList provenance={provenance} />
}
