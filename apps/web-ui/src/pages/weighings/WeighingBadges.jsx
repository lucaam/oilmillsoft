import { useTranslation } from 'react-i18next'
import { EuiBadge } from '@elastic/eui'

const STATUS_COLOR = { validated: 'success', unvalidated: 'warning', no_customer: 'danger' }

// The status as a label (never a colour alone: the text says it, §2.1).
export function StatusBadge({ weighing }) {
  const { t } = useTranslation()
  const key = weighing.status_key
  return (
    <EuiBadge color={STATUS_COLOR[key] ?? 'hollow'} data-test-subj="weighing-status">
      {weighing.pending_validation && !weighing.is_validated ? t('weighings_lifecycle.status_validation_pending') : t(`weighings.status_${key}`)}
    </EuiBadge>
  )
}

// The operations of the row still on this device (§3.7): waiting, to resolve, or refused.
export function SyncBadge({ state }) {
  const { t } = useTranslation()
  if (state === 'conflict') {
    return <EuiBadge color="danger" iconType="warning" data-test-subj="row-sync-conflict">{t('weighings_lifecycle.sync_conflict')}</EuiBadge>
  }
  if (state === 'failed') {
    return <EuiBadge color="danger" iconType="error" data-test-subj="row-sync-failed">{t('weighings_lifecycle.sync_failed')}</EuiBadge>
  }
  return <EuiBadge color="warning" iconType="clock" data-test-subj="row-sync-pending">{t('weighings_lifecycle.sync_pending')}</EuiBadge>
}
