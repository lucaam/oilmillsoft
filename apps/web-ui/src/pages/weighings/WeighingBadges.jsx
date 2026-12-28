import { useTranslation } from 'react-i18next'
import { IconAlertTriangle, IconClock, IconX } from '@tabler/icons-react'
import { StatusBadge } from '../../ui'

const TONE = { validated: 'success', unvalidated: 'warning', no_customer: 'danger' }

// The status as a label, never as a colour alone.
export function WeighingStatusBadge({ weighing }) {
  const { t } = useTranslation()
  const key = weighing.status_key
  return (
    <StatusBadge tone={TONE[key] ?? 'neutral'} data-test-subj="weighing-status">
      {weighing.pending_validation && !weighing.is_validated ? t('weighings_lifecycle.status_validation_pending') : t(`weighings.status_${key}`)}
    </StatusBadge>
  )
}

// The operations of the row still on this device: waiting, to resolve, or refused.
export function SyncBadge({ state }) {
  const { t } = useTranslation()
  if (state === 'conflict') {
    return <StatusBadge tone="danger" leftSection={<IconAlertTriangle size={12} />} data-test-subj="row-sync-conflict">{t('weighings_lifecycle.sync_conflict')}</StatusBadge>
  }
  if (state === 'failed') {
    return <StatusBadge tone="danger" leftSection={<IconX size={12} />} data-test-subj="row-sync-failed">{t('weighings_lifecycle.sync_failed')}</StatusBadge>
  }
  return <StatusBadge tone="warning" leftSection={<IconClock size={12} />} data-test-subj="row-sync-pending">{t('weighings_lifecycle.sync_pending')}</StatusBadge>
}
