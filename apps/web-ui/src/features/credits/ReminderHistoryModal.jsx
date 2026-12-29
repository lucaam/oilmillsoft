import { useEffect, useState } from 'react'
import { Loader, Modal, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { DataTable, ErrorAlert, StatusBadge } from '../../ui'
import { errorText } from './creditsApi'

const OUTCOME_TONE = { sent: 'success', queued: 'info', failed: 'danger', skipped: 'neutral' }

// The payment summaries sent about one credit (GET /credits/{id}/reminders/): when, by which
// channel, with which outcome and by whom; never the text nor the contact.
export default function ReminderHistoryModal({ credit, onClose }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    apiFetch(`/credits/${credit.id}/reminders/`, { signal: controller.signal })
      .then((data) => setRows(data?.results ?? []))
      .catch((err) => { if (err?.name !== 'AbortError') setError(errorText(err, 'credits.reminders.load_failed')) })
    return () => controller.abort()
  }, [credit.id])

  const columns = [
    { field: 'created_at', name: t('credits.reminders.when'), dataType: 'date', render: (value) => formatDateTime(value) },
    { field: 'channel', name: t('credits.reminders.channel'), render: (value) => t(`notices.channel.${value}`, { defaultValue: value }) },
    { field: 'status', name: t('credits.reminders.outcome'), render: (value, row) => (
      <Stack gap={2} align="flex-start">
        <StatusBadge tone={OUTCOME_TONE[value] ?? 'neutral'}>{t(`notices.status.${value}`, { defaultValue: value })}</StatusBadge>
        {row.error_code && <Text size="xs" c="dimmed">{t(`notices.reason.${row.error_code}`, { defaultValue: row.error_code, code: row.error_code })}</Text>}
      </Stack>
    ) },
    { field: 'requested_by_username', name: t('credits.reminders.by'), render: (value) => value || '—' },
  ]

  return (
    <Modal opened onClose={onClose} size="lg" title={t('credits.reminders.title', { number: credit.queue_number })}
      attributes={{ content: { 'data-test-subj': 'credits-reminders-modal' } }}>
      <ErrorAlert error={error} data-test-subj="credits-reminders-error" />
      {!error && rows === null && <Loader size="md" />}
      {rows !== null && (
        <DataTable
          items={rows}
          columns={columns}
          searchable={false}
          initialSort={{ field: 'created_at', direction: 'desc' }}
          caption={t('credits.reminders.title', { number: credit.queue_number })}
          rowProps={(row) => ({ 'data-test-subj': `credits-reminder-${row.id}` })}
          noItemsMessage={t('credits.reminders.empty')}
        />
      )}
    </Modal>
  )
}
