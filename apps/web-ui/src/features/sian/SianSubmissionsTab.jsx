import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Code, Group, NativeSelect, Stack, Text, Tooltip } from '@mantine/core'
import { IconDownload, IconFileImport, IconList, IconUpload } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ConfirmModal, DataTable, ErrorAlert, StatusBadge, notify } from '../../ui'
import SianOutcomeModal from './SianOutcomeModal'
import { PAGE_SIZE, SIAN_EVENTS, adapterName, downloadFile, paths, sianErrorText, useIdempotentSend } from './sianApi'

const STATUS_TONES = { generated: 'warning', uploaded: 'brand', outcome_imported: 'success' }
const OUTCOME_TONES = { acquired: 'success', acquired_with_errors: 'warning', rejected: 'danger', processing: 'neutral' }
const SUBMISSION_STATUSES = ['', 'generated', 'uploaded', 'outcome_imported']

// "Invii" of the registry (`sian-submissions-table`, rows `sian-submission-row-<id>`): each file
// with its format by name and version (a provisional, unofficial layout is marked), its lines, its sha256 and its
// steps. For the policy sian_confirm_roles: "Scarica" (`sian-submission-download`), "Caricato sul
// portale" (`sian-submission-uploaded`, after a confirmation), "Importa esito"
// (`sian-outcome-import`). "Righe" (`sian-submission-lines`) shows the lines of the file in the
// registry. `focusId` highlights a submission (from a line's flyout).
export default function SianSubmissionsTab({ user, focusId, onShowLines, refreshKey = 0 }) {
  const { t } = useTranslation()
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [outcomeFor, setOutcomeFor] = useState(null)
  const [uploading, setUploading] = useState(null)
  const sender = useIdempotentSend()
  const canWrite = can(user, 'sian.confirm')

  const load = useCallback(async (signal) => {
    setLoading(true)
    const query = new URLSearchParams({ page: String(page + 1), page_size: String(pageSize) })
    if (status) query.set('status', status)
    try {
      setData(await apiFetch(`${paths.submissions}?${query}`, { signal }))
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      // a failed read is an error, never "no submissions": what was shown stays
      setError(sianErrorText(err, 'sian.submissions.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [page, pageSize, status])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => onDataChanged(SIAN_EVENTS, () => load()), [load])
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    if (refreshKey > 0) loadRef.current()
  }, [refreshKey])

  const download = async (submission) => {
    setBusyId(submission.id)
    try {
      await downloadFile(paths.submissionFile(submission.id), submission.filename || `sian-${submission.id}.zip`)
    } catch (err) {
      notify.error(sianErrorText(err, 'sian.submissions.download_failed'))
    } finally {
      setBusyId(null)
    }
  }

  const markUploaded = async (submission) => {
    setBusyId(submission.id)
    try {
      await sender.send(`uploaded:${submission.id}`, (idempotencyKey) => apiFetch(paths.submissionUploaded(submission.id), { method: 'POST', idempotencyKey }))
      notify.success(t('sian.submissions.uploaded_done', { id: submission.id }))
      load()
    } catch (err) {
      notify.error(sianErrorText(err, 'sian.submissions.uploaded_failed'))
    } finally {
      setBusyId(null)
    }
  }

  const rows = data?.results ?? []
  const columns = [
    {
      field: 'id', name: t('sian.submissions.columns.file'),
      render: (id, submission) => (
        <Stack gap={0}>
          <Text size="sm" fw={600}>#{id} · {submission.filename || '—'}</Text>
          <Text size="xs" c="dimmed">{t('sian.submissions.created', { date: formatDateTime(submission.created_at), user: submission.created_by ?? '—' })}</Text>
        </Stack>
      ),
    },
    {
      field: 'adapter', name: t('sian.submissions.columns.adapter'),
      render: (adapter, submission) => (
        <Group gap="xs" wrap="wrap">
          <Stack gap={0}>
            <Text size="sm" data-test-subj={`sian-submission-format-${submission.id}`}>{adapterName(t, adapter)}</Text>
            {submission.adapter_version && <Text size="xs" c="dimmed">{t('sian.submissions.adapter_version', { version: submission.adapter_version })}</Text>}
          </Stack>
          {!submission.official && (
            <Tooltip label={t('sian.provisional.short')} multiline maw={280}>
              <span tabIndex={0}><StatusBadge tone="warning" data-test-subj="sian-submission-provisional">{t('sian.provisional.badge')}</StatusBadge></span>
            </Tooltip>
          )}
        </Group>
      ),
    },
    { field: 'line_count', name: t('sian.submissions.columns.lines'), align: 'right' },
    {
      field: 'sha256', name: t('sian.submissions.columns.sha256'),
      render: (sha) => <Tooltip label={sha || '—'}><Code tabIndex={0}>{sha ? `${sha.slice(0, 12)}…` : '—'}</Code></Tooltip>,
    },
    {
      field: 'status', name: t('sian.submissions.columns.status'),
      render: (value, submission) => (
        <Stack gap={2} align="flex-start">
          <StatusBadge tone={STATUS_TONES[value] ?? 'neutral'} data-status={value} data-test-subj={`sian-submission-status-${submission.id}`}>
            {t(`sian.submission_statuses.${value}`, { defaultValue: value })}
          </StatusBadge>
          {submission.uploaded_at && <Text size="xs" c="dimmed">{t('sian.submissions.uploaded_at', { date: formatDateTime(submission.uploaded_at), user: submission.uploaded_by ?? '—' })}</Text>}
        </Stack>
      ),
    },
    {
      field: 'outcome_status', name: t('sian.submissions.columns.outcome'),
      render: (value, submission) => (
        <Stack gap={2} align="flex-start">
          {value ? <StatusBadge tone={OUTCOME_TONES[value] ?? 'neutral'}>{t(`sian.file_outcomes.${value}`, { defaultValue: value })}</StatusBadge> : <span>—</span>}
          <Text size="xs" c="dimmed" data-test-subj={`sian-submission-counts-${submission.id}`}>
            {t('sian.submissions.counts', {
              exported: submission.counts?.exported ?? 0, accepted: (submission.counts?.accepted ?? 0) + (submission.counts?.accepted_with_errors ?? 0),
              rejected: submission.counts?.rejected ?? 0,
            })}
          </Text>
        </Stack>
      ),
    },
    {
      name: t('sian.columns.actions'),
      render: (submission) => (
        <Group gap={4} wrap="wrap">
          <Button variant="subtle" size="xs" leftSection={<IconList size={14} />} onClick={() => onShowLines?.(submission.id)} data-test-subj="sian-submission-lines">
            {t('sian.submissions.lines')}
          </Button>
          {canWrite && (
            <Button variant="subtle" size="xs" leftSection={<IconDownload size={14} />} loading={busyId === submission.id} onClick={() => download(submission)} data-test-subj="sian-submission-download">
              {t('sian.actions.download')}
            </Button>
          )}
          {canWrite && submission.status === 'generated' && (
            <OnlineOnly showReason={false}>
              <Button variant="subtle" size="xs" leftSection={<IconUpload size={14} />} disabled={busyId === submission.id} onClick={() => setUploading(submission)} data-test-subj="sian-submission-uploaded">
                {t('sian.actions.uploaded')}
              </Button>
            </OnlineOnly>
          )}
          {canWrite && submission.status !== 'generated' && (submission.counts?.exported ?? 1) > 0 && (
            <OnlineOnly showReason={false}>
              <Button variant="subtle" size="xs" leftSection={<IconFileImport size={14} />} onClick={() => setOutcomeFor(submission)} data-test-subj="sian-outcome-import">
                {t('sian.actions.outcome')}
              </Button>
            </OnlineOnly>
          )}
        </Group>
      ),
    },
  ]

  return (
    <Stack gap="sm">
      <Group gap="sm" wrap="wrap">
        <NativeSelect aria-label={t('sian.submissions.columns.status')} value={status} onChange={(event) => { setStatus(event.currentTarget.value); setPage(0) }}
          data={SUBMISSION_STATUSES.map((value) => ({ value, label: value ? t(`sian.submission_statuses.${value}`) : t('sian.filters.all_statuses') }))}
          data-test-subj="sian-submissions-filter-status" />
        <Text size="xs" c="dimmed" flex={1}>{t('sian.submissions.help')}</Text>
      </Group>
      {error && (
        <ErrorAlert error={error} data-test-subj="sian-submissions-error">
          <Button size="xs" variant="outline" color="red" mt="xs" onClick={() => load()} data-test-subj="sian-submissions-retry">{t('sian.retry')}</Button>
        </ErrorAlert>
      )}
      <DataTable
        caption={t('sian.submissions.caption')}
        items={rows}
        columns={columns}
        loading={loading}
        searchable={false}
        pagination={{ total: data?.count ?? 0, pageIndex: page, pageSize, onChange: (next) => { setPage(next.pageIndex); setPageSize(next.pageSize) } }}
        rowProps={(submission) => ({
          'data-test-subj': `sian-submission-row-${submission.id}`,
          ...(focusId === submission.id ? { bg: 'var(--mantine-primary-color-light)' } : {}),
        })}
        noItemsMessage={error ? t('sian.submissions.load_failed') : t('sian.submissions.none')}
        data-test-subj="sian-submissions-table"
      />
      {uploading && (
        <ConfirmModal
          title={t('sian.submissions.uploaded_title', { id: uploading.id })}
          confirmLabel={t('sian.actions.uploaded')}
          onClose={() => setUploading(null)}
          onConfirm={() => {
            const submission = uploading
            setUploading(null)
            markUploaded(submission)
          }}
        >
          {t('sian.submissions.uploaded_confirm', { count: uploading.line_count })}
        </ConfirmModal>
      )}
      {outcomeFor && (
        <SianOutcomeModal
          submission={outcomeFor}
          onCancel={() => setOutcomeFor(null)}
          onDone={(answer) => {
            setOutcomeFor(null)
            const counts = answer?.counts ?? {}
            notify.success(
              t('sian.outcome.done', {
                accepted: (counts.accepted ?? 0) + (counts.accepted_with_errors ?? 0), rejected: counts.rejected ?? 0, processing: counts.processing ?? 0,
              }),
              (answer?.revision_ids ?? []).length > 0 ? t('sian.outcome.revisions', { count: answer.revision_ids.length }) : undefined,
            )
            load()
          }}
        />
      )}
    </Stack>
  )
}
