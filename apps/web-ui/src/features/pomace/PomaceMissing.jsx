import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Stack, Text } from '@mantine/core'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime, formatKg } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, ErrorAlert, Notice, ReasonModal, notify } from '../../ui'
import { useSubmissionKeys } from '../credits/creditsApi'
import { POMACE, REASON_MIN, errorText } from './pomaceApi'

// The millings of the campaign completed without their pomace (the percentage was missing then):
// nothing shows while there are none. With stock.adjust the production is recorded now, dated at
// the completion with today's percentage, and a reason. Props: { user, percentConfigured, onChanged() }
export default function PomaceMissing({ user, percentConfigured, onChanged }) {
  const { t } = useTranslation()
  const submissions = useSubmissionKeys()
  const [missing, setMissing] = useState(null)
  const [error, setError] = useState('')
  const [recording, setRecording] = useState(null)
  const canAdjust = can(user, 'stock.adjust')

  const load = useCallback(async () => {
    try {
      const data = await apiFetch(`${POMACE.missing}?page_size=100`)
      setMissing(data.results ?? [])
      setError('')
    } catch (err) {
      setError(errorText(err, 'pomace.missing.load_failed'))
    }
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['pomace.'], load), [load])

  const record = async (reason) => {
    const batch = recording
    try {
      await submissions.send(`missing:${batch.milling_batch_id}`, (idempotencyKey) => apiFetch(POMACE.missing, {
        method: 'POST', body: { milling_batch_id: batch.milling_batch_id, reason }, idempotencyKey,
      }))
    } catch (err) {
      throw errorText(err, 'pomace.missing.record_failed')
    }
    setRecording(null)
    notify.success(t('pomace.missing.recorded', { number: batch.queue_number }))
    load()
    onChanged?.()
  }

  if (error && !missing) return <ErrorAlert error={error} data-test-subj="pomace-missing-error" />
  if (!missing?.length) return null

  const columns = [
    { field: 'queue_number', name: t('pomace.partite.partita'), render: (number) => t('pomace.partita', { number }) },
    { field: 'completed_at', name: t('pomace.missing.completed_at'), render: (value) => formatDateTime(value) },
    { field: 'olives_kg', name: t('pomace.missing.olives'), align: 'right', render: (value) => formatKg(value) },
    { field: 'theoretical_kg', name: t('pomace.missing.theoretical'), align: 'right', render: (value) => (value ? formatKg(value) : '—') },
  ]
  const actions = canAdjust ? [{
    name: t('pomace.missing.record'),
    render: (batch) => (
      <OnlineOnly showReason={false}>
        <Button size="xs" variant="subtle" disabled={!percentConfigured} onClick={() => setRecording(batch)}
          data-test-subj={`pomace-missing-record-${batch.milling_batch_id}`}>
          {t('pomace.missing.record')}
        </Button>
      </OnlineOnly>
    ),
  }] : undefined

  return (
    <Stack gap="sm" data-test-subj="pomace-missing">
      <Notice title={t('pomace.missing.title', { count: missing.length })}>
        <Text size="sm">{t(canAdjust ? 'pomace.missing.help' : 'pomace.missing.help_read_only')}</Text>
      </Notice>
      <Box>
        <DataTable items={missing} columns={columns} actions={actions} itemId="milling_batch_id" searchable={false} stickyHeader={false}
          caption={t('pomace.missing.title', { count: missing.length })} rowProps={(batch) => ({ 'data-test-subj': `pomace-missing-row-${batch.milling_batch_id}` })} />
      </Box>
      {recording && (
        <ReasonModal
          title={t('pomace.missing.record_title', { number: recording.queue_number })}
          description={t('pomace.missing.record_help')}
          label={t('pomace.reason')}
          minLength={REASON_MIN}
          confirmLabel={t('pomace.missing.record')}
          danger={false}
          testSubj="pomace-missing-record"
          onConfirm={record}
          onClose={() => setRecording(null)}
        />
      )}
    </Stack>
  )
}
