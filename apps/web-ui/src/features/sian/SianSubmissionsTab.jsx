import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiToolTip,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useDialog from '../../hooks/useDialog'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import SianOutcomeModal from './SianOutcomeModal'
import { PAGE_SIZE, SIAN_EVENTS, downloadFile, paths, sianErrorText, useIdempotentSend } from './sianApi'

const STATUS_COLORS = { generated: 'warning', uploaded: 'primary', outcome_imported: 'success' }
const OUTCOME_COLORS = { acquired: 'success', acquired_with_errors: 'warning', rejected: 'danger', processing: 'hollow' }
const SUBMISSION_STATUSES = ['', 'generated', 'uploaded', 'outcome_imported']

// "Invii" of the registry (§9.3 "Invio in due passi", §9.5; `sian-submissions-table`, rows
// `sian-submission-row-<id>`): each file with its adapter (a provisional, unofficial layout is
// marked), its lines, its sha256 and its steps. For the policy sian_confirm_roles: "Scarica"
// (`sian-submission-download`, the ZIP through the blob path of the API, no-store), "Caricato sul
// portale" (`sian-submission-uploaded`, after a confirmation), "Importa esito"
// (`sian-outcome-import`). "Righe" (`sian-submission-lines`) shows the lines of the file in the
// registry. `focusId` highlights a submission (from a line's flyout).
// Props: { user, focusId?, onShowLines(submissionId), refreshKey? }
export default function SianSubmissionsTab({ user, focusId, onShowLines, refreshKey = 0 }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { confirm, dialog } = useDialog()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(0)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [outcomeFor, setOutcomeFor] = useState(null)
  const sender = useIdempotentSend()
  const canWrite = can(user, 'sian.confirm')

  const load = useCallback(async (signal) => {
    setLoading(true)
    const query = new URLSearchParams({ page: String(page + 1), page_size: String(PAGE_SIZE) })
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
  }, [page, status])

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
      addToast({ title: sianErrorText(err, 'sian.submissions.download_failed'), color: 'danger' })
    } finally {
      setBusyId(null)
    }
  }

  const markUploaded = async (submission) => {
    const ok = await confirm(t('sian.submissions.uploaded_confirm', { count: submission.line_count }), {
      title: t('sian.submissions.uploaded_title', { id: submission.id }), confirmText: t('sian.actions.uploaded'),
    })
    if (!ok) return
    setBusyId(submission.id)
    try {
      await sender.send(`uploaded:${submission.id}`, (idempotencyKey) => apiFetch(paths.submissionUploaded(submission.id), { method: 'POST', idempotencyKey }))
      addToast({ title: t('sian.submissions.uploaded_done', { id: submission.id }), color: 'success' })
      load()
    } catch (err) {
      addToast({ title: sianErrorText(err, 'sian.submissions.uploaded_failed'), color: 'danger' })
    } finally {
      setBusyId(null)
    }
  }

  const rows = data?.results ?? []
  const columns = [
    {
      field: 'id', name: t('sian.submissions.columns.file'),
      render: (id, submission) => (
        <EuiFlexGroup direction="column" gutterSize="none" responsive={false}>
          <EuiFlexItem><strong>#{id} · {submission.filename || '—'}</strong></EuiFlexItem>
          <EuiFlexItem>
            <EuiText size="xs" color="subdued">{t('sian.submissions.created', { date: formatDateTime(submission.created_at), user: submission.created_by ?? '—' })}</EuiText>
          </EuiFlexItem>
        </EuiFlexGroup>
      ),
    },
    {
      field: 'adapter', name: t('sian.submissions.columns.adapter'),
      render: (adapter, submission) => (
        <EuiFlexGroup gutterSize="xs" wrap responsive={false} alignItems="center">
          <EuiFlexItem grow={false}><EuiText size="s">{adapter} {submission.adapter_version}</EuiText></EuiFlexItem>
          {!submission.official && (
            <EuiFlexItem grow={false}>
              <EuiToolTip content={t('sian.provisional.short')}>
                <EuiBadge tabIndex={0} color="warning" data-test-subj="sian-submission-provisional">{t('sian.provisional.badge')}</EuiBadge>
              </EuiToolTip>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    },
    { field: 'line_count', name: t('sian.submissions.columns.lines'), align: 'right' },
    {
      field: 'sha256', name: t('sian.submissions.columns.sha256'),
      render: (sha) => <EuiToolTip content={sha}><code tabIndex={0}>{sha ? `${sha.slice(0, 12)}…` : '—'}</code></EuiToolTip>,
    },
    {
      field: 'status', name: t('sian.submissions.columns.status'),
      render: (value, submission) => (
        <EuiFlexGroup direction="column" gutterSize="none" responsive={false}>
          <EuiFlexItem>
            <span><EuiBadge color={STATUS_COLORS[value] ?? 'default'} data-status={value} data-test-subj={`sian-submission-status-${submission.id}`}>{t(`sian.submission_statuses.${value}`, { defaultValue: value })}</EuiBadge></span>
          </EuiFlexItem>
          {submission.uploaded_at && <EuiFlexItem><EuiText size="xs" color="subdued">{t('sian.submissions.uploaded_at', { date: formatDateTime(submission.uploaded_at), user: submission.uploaded_by ?? '—' })}</EuiText></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    },
    {
      field: 'outcome_status', name: t('sian.submissions.columns.outcome'),
      render: (value, submission) => (
        <EuiFlexGroup direction="column" gutterSize="none" responsive={false}>
          {value ? <EuiFlexItem><span><EuiBadge color={OUTCOME_COLORS[value] ?? 'default'}>{t(`sian.file_outcomes.${value}`, { defaultValue: value })}</EuiBadge></span></EuiFlexItem> : <EuiFlexItem>—</EuiFlexItem>}
          <EuiFlexItem>
            <EuiText size="xs" color="subdued" data-test-subj={`sian-submission-counts-${submission.id}`}>
              {t('sian.submissions.counts', {
                exported: submission.counts?.exported ?? 0, accepted: (submission.counts?.accepted ?? 0) + (submission.counts?.accepted_with_errors ?? 0),
                rejected: submission.counts?.rejected ?? 0,
              })}
            </EuiText>
          </EuiFlexItem>
        </EuiFlexGroup>
      ),
    },
    {
      name: t('sian.columns.actions'),
      render: (submission) => (
        <EuiFlexGroup gutterSize="xs" wrap responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="xs" iconType="list" css={target} onClick={() => onShowLines?.(submission.id)} data-test-subj="sian-submission-lines">{t('sian.submissions.lines')}</EuiButtonEmpty>
          </EuiFlexItem>
          {canWrite && (
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty size="xs" iconType="download" css={target} isLoading={busyId === submission.id} onClick={() => download(submission)} data-test-subj="sian-submission-download">
                {t('sian.actions.download')}
              </EuiButtonEmpty>
            </EuiFlexItem>
          )}
          {canWrite && submission.status === 'generated' && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="xs" iconType="exportAction" css={target} isDisabled={busyId === submission.id} onClick={() => markUploaded(submission)} data-test-subj="sian-submission-uploaded">
                  {t('sian.actions.uploaded')}
                </EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
          {canWrite && submission.status !== 'generated' && (submission.counts?.exported ?? 1) > 0 && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="xs" iconType="importAction" css={target} onClick={() => setOutcomeFor(submission)} data-test-subj="sian-outcome-import">
                  {t('sian.actions.outcome')}
                </EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    },
  ]

  return (
    <>
      <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} wrap>
        <EuiFlexItem grow={false}>
          <EuiSelect compressed aria-label={t('sian.submissions.columns.status')} value={status} onChange={(event) => { setStatus(event.target.value); setPage(0) }}
            options={SUBMISSION_STATUSES.map((value) => ({ value, text: value ? t(`sian.submission_statuses.${value}`) : t('sian.filters.all_statuses') }))}
            data-test-subj="sian-submissions-filter-status" />
        </EuiFlexItem>
        <EuiFlexItem>
          <EuiText size="xs" color="subdued"><p>{t('sian.submissions.help')}</p></EuiText>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="sian-submissions-error">
            <EuiButton size="s" color="danger" onClick={() => load()} data-test-subj="sian-submissions-retry">{t('sian.retry')}</EuiButton>
          </EuiCallOut>
          <EuiSpacer size="s" />
        </>
      )}
      <EuiBasicTable
        tableCaption={t('sian.submissions.caption')}
        items={rows}
        itemId="id"
        columns={columns}
        loading={loading}
        rowProps={(submission) => ({
          'data-test-subj': `sian-submission-row-${submission.id}`,
          ...(focusId === submission.id ? { isSelected: true } : {}),
        })}
        pagination={{ pageIndex: page, pageSize: PAGE_SIZE, totalItemCount: data?.count ?? 0, showPerPageOptions: false }}
        onChange={({ page: next }) => next && setPage(next.index)}
        noItemsMessage={error ? t('sian.submissions.load_failed') : loading ? t('sian.loading') : t('sian.submissions.none')}
        data-test-subj="sian-submissions-table"
      />
      {outcomeFor && (
        <SianOutcomeModal
          submission={outcomeFor}
          onCancel={() => setOutcomeFor(null)}
          onDone={(answer) => {
            setOutcomeFor(null)
            const counts = answer?.counts ?? {}
            addToast({
              title: t('sian.outcome.done', {
                accepted: (counts.accepted ?? 0) + (counts.accepted_with_errors ?? 0), rejected: counts.rejected ?? 0, processing: counts.processing ?? 0,
              }),
              text: (answer?.revision_ids ?? []).length > 0 ? t('sian.outcome.revisions', { count: answer.revision_ids.length }) : undefined,
              color: 'success',
            })
            load()
          }}
        />
      )}
      {dialog}
    </>
  )
}
