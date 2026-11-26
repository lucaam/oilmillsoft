import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDescriptionList,
  EuiEmptyPrompt,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import SianReasonModal from '../sian/SianReasonModal'
import { useIdempotentSend } from '../sian/sianApi'
import { COLD_STATUSES, PAGE_SIZE, POINTS, celsiusLabel, celsiusText, codeText, listQuery, paths, qualityErrorText } from './qualityApi'

const STATUS_COLORS = Object.freeze({ eligible: 'success', not_eligible: 'danger', unknown: 'hollow' })

// A reading by hand (POST /quality/temperature-readings/) from the form, null while incomplete:
// the milling, the point, the moment (a local day and time; a day without a time: now when it is
// today, noon of another day, the server's rule) and the degrees (one decimal, −5…60).
export function readingBody(batchId, form) {
  const celsius = celsiusText(form.celsius)
  if (!batchId || !celsius || !POINTS.includes(form.point) || !form.day) return null
  return { milling_batch_id: batchId, point: form.point, celsius, measured_at: form.time ? `${form.day}T${form.time}:00` : form.day }
}

const flagsText = (t, flags) => {
  if (flags?.first_cold_pressing) return t('quality.cold.first_cold_pressing')
  if (flags?.cold_extraction) return t('quality.cold.cold_extraction')
  return t('quality.cold.none')
}

// The detail of a milling (`quality-milling-flyout`): its eligibility to the "a freddo" (saved and
// as it would be now, with the reasons), its readings (`quality-reading-row-<id>`, voided with a
// reason `quality-reading-void-<id>`), a reading by hand (`quality-reading-point`,
// `quality-reading-day`, `quality-reading-time`, `quality-reading-celsius`, `quality-reading-save`)
// and "Ricalcola" (`quality-milling-evaluate`) after the line or the declaration changed.
function MillingFlyout({ batchId, user, onClose }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState({ point: 'malaxer_paste', day: millToday(), time: '', celsius: '' })
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [voiding, setVoiding] = useState(null)
  const sender = useIdempotentSend()
  const canWrite = can(user, 'quality.write')

  const load = useCallback(async (signal) => {
    try {
      setDetail(await apiFetch(paths.milling(batchId), { signal }))
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(qualityErrorText(err, 'quality.millings.load_failed'))
    }
  }, [batchId])
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  const body = readingBody(batchId, form)
  const record = async () => {
    if (busy || !body) return
    setBusy(true)
    setFormError('')
    try {
      await sender.send(`reading:${JSON.stringify(body)}`, (idempotencyKey) => apiFetch(paths.readings, { method: 'POST', body, idempotencyKey }))
      setForm((previous) => ({ ...previous, celsius: '' }))
      addToast({ title: t('quality.millings.reading_done'), color: 'success' })
      load()
    } catch (err) {
      setFormError(qualityErrorText(err, 'quality.millings.reading_failed'))
    } finally {
      setBusy(false)
    }
  }

  const evaluate = async () => {
    try {
      setDetail(await apiFetch(paths.millingEvaluate(batchId), { method: 'POST' }))
    } catch (err) {
      addToast({ title: qualityErrorText(err, 'quality.millings.evaluate_failed'), color: 'danger' })
    }
  }

  const voidReading = async ({ reason }) => {
    const reading = voiding
    try {
      await sender.send(`void-reading:${reading.id}`, (idempotencyKey) => apiFetch(paths.readingVoid(reading.id), { method: 'POST', body: { reason }, idempotencyKey }))
    } catch (err) {
      throw new Error(qualityErrorText(err, 'quality.millings.void_failed'))
    }
    setVoiding(null)
    load()
  }

  const readingColumns = [
    { field: 'measured_at', name: t('quality.millings.columns.measured_at'), render: (value) => formatDateTime(value) },
    { field: 'point', name: t('quality.millings.columns.point'), render: (point) => t(`quality.points.${point}`) },
    { field: 'celsius', name: t('quality.millings.columns.celsius'), render: (value, reading) => <span data-test-subj={`quality-reading-celsius-${reading.id}`}>{celsiusLabel(value)}</span> },
    { field: 'source', name: t('quality.millings.columns.source'), render: (source) => t(`quality.sources.${source}`) },
    {
      name: t('quality.actions'),
      render: (reading) => (reading.voided ? <EuiBadge color="default">{t('quality.voided')}</EuiBadge> : (canWrite ? (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="s" color="danger" iconType="cross" onClick={() => setVoiding(reading)} css={target}
            data-test-subj={`quality-reading-void-${reading.id}`}>{t('quality.void')}</EuiButtonEmpty>
        </OnlineOnly>
      ) : null)),
    },
  ]

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="quality-milling-title" data-test-subj="quality-milling-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="quality-milling-title">{t('quality.millings.detail_title', { number: detail?.queue_number ?? '…' })}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {error && <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="quality-milling-error" />}
        {detail && (
          <>
            <EuiDescriptionList compressed type="column" listItems={[
              { title: t('quality.millings.columns.line'), description: detail.line ? `${detail.line.code} · ${t(`quality.systems.${detail.line.extraction_system || 'unset'}`)}` : '—' },
              { title: t('quality.millings.columns.status'), description: <EuiBadge color={STATUS_COLORS[detail.cold_status]} data-test-subj="quality-milling-status">{t(`quality.cold_status.${detail.cold_status}`)}</EuiBadge> },
              { title: t('quality.millings.columns.max'), description: <span data-test-subj="quality-milling-max">{celsiusLabel(detail.cold_max_c)}</span> },
              { title: t('quality.millings.allowed'), description: <span data-test-subj="quality-milling-allowed">{flagsText(t, detail.allowed_flags)}</span> },
              { title: t('quality.millings.threshold'), description: celsiusLabel(detail.current.threshold_c) },
            ]} />
            {detail.cold_reasons.length > 0 && (
              <>
                <EuiSpacer size="s" />
                <EuiFlexGroup gutterSize="xs" wrap responsive={false} data-test-subj="quality-milling-reasons">
                  {detail.cold_reasons.map((code) => <EuiFlexItem grow={false} key={code}><EuiBadge color="warning">{codeText(code)}</EuiBadge></EuiFlexItem>)}
                </EuiFlexGroup>
              </>
            )}
            {detail.current.status !== detail.cold_status && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut size="s" color="warning" iconType="refresh" title={t('quality.millings.stale', { status: t(`quality.cold_status.${detail.current.status}`) })}
                  data-test-subj="quality-milling-stale" />
              </>
            )}
            {canWrite && detail.completed_at && (
              <>
                <EuiSpacer size="s" />
                <OnlineOnly>
                  <EuiButton size="s" iconType="refresh" onClick={evaluate} css={target} data-test-subj="quality-milling-evaluate">{t('quality.millings.evaluate')}</EuiButton>
                </OnlineOnly>
              </>
            )}
            <EuiSpacer size="m" />
            <EuiTitle size="xs"><h3>{t('quality.millings.readings')}</h3></EuiTitle>
            <EuiBasicTable tableCaption={t('quality.millings.readings')} items={detail.readings ?? []} columns={readingColumns}
              rowProps={(reading) => ({ 'data-test-subj': `quality-reading-row-${reading.id}` })} noItemsMessage={t('quality.millings.no_readings')}
              data-test-subj="quality-readings-table" />
            {canWrite && (
              <>
                <EuiSpacer size="m" />
                <EuiTitle size="xxs"><h4>{t('quality.millings.new_reading')}</h4></EuiTitle>
                <EuiSpacer size="s" />
                <EuiFlexGroup gutterSize="s" wrap responsive={false} alignItems="flexEnd">
                  <EuiFlexItem style={{ minWidth: 180 }}>
                    <EuiFormRow label={t('quality.millings.columns.point')}>
                      <EuiSelect value={form.point} onChange={(event) => setForm((previous) => ({ ...previous, point: event.target.value }))}
                        options={POINTS.map((value) => ({ value, text: t(`quality.points.${value}`) }))} data-test-subj="quality-reading-point" />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem style={{ minWidth: 150 }}>
                    <EuiFormRow label={t('quality.millings.day')}>
                      <EuiFieldText type="date" max={millToday()} value={form.day} onChange={(event) => setForm((previous) => ({ ...previous, day: event.target.value }))}
                        data-test-subj="quality-reading-day" />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem style={{ minWidth: 110 }}>
                    <EuiFormRow label={t('quality.millings.time')} helpText={t('quality.samples.time_help')}>
                      <EuiFieldText type="time" value={form.time} onChange={(event) => setForm((previous) => ({ ...previous, time: event.target.value }))}
                        data-test-subj="quality-reading-time" />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem style={{ minWidth: 110 }}>
                    <EuiFormRow label={t('quality.millings.columns.celsius')} isInvalid={form.celsius !== '' && !celsiusText(form.celsius)}
                      error={t('quality.millings.celsius_invalid')}>
                      <EuiFieldText value={form.celsius} inputMode="decimal" append="°C" isInvalid={form.celsius !== '' && !celsiusText(form.celsius)}
                        onChange={(event) => setForm((previous) => ({ ...previous, celsius: event.target.value }))} data-test-subj="quality-reading-celsius" />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem grow={false}>
                    <OnlineOnly>
                      <EuiButton fill isLoading={busy} isDisabled={!body} onClick={record} css={target} data-test-subj="quality-reading-save">{t('quality.save')}</EuiButton>
                    </OnlineOnly>
                  </EuiFlexItem>
                </EuiFlexGroup>
                {formError && (
                  <>
                    <EuiSpacer size="s" />
                    <EuiCallOut size="s" color="danger" iconType="error" title={formError} data-test-subj="quality-reading-error" />
                  </>
                )}
              </>
            )}
          </>
        )}
      </EuiFlyoutBody>
      {voiding && (
        <SianReasonModal title={t('quality.millings.void_title')} description={t('quality.millings.void_help')} confirmText={t('quality.void')} danger
          testSubj="quality-reading-void" onConfirm={voidReading} onCancel={() => setVoiding(null)} />
      )}
    </EuiFlyout>
  )
}

// The tab "Moliture e temperature" (`quality-tab-millings`; §1.2 "Estratto a freddo e prima
// spremitura a freddo", Q-10…Q-14): the millings, newest first (`quality-millings-table`, rows
// `quality-milling-row-<batch id>`), with their eligibility (`quality-milling-status-<id>`: below
// 27 °C, with the declaration and a line whose system allows the mention), the highest reading and
// the mention it allows; filtered by status (`quality-millings-status`). A row opens the
// MillingFlyout (`quality-milling-open-<id>`).
// Props: { user }
export default function MillingsTab({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)

  const load = useCallback(async (signal) => {
    setLoading(true)
    try {
      setData(await apiFetch(`${paths.millings}?${listQuery({ cold_status: status }, { page, pageSize })}`, { signal }))
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(qualityErrorText(err, 'quality.millings.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [status, page, pageSize])
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  // a completion or a reopening is announced by the queue (queue.*), a reading by the quality
  useEffect(() => onDataChanged(['quality.', 'queue.'], () => load()), [load])

  const items = useMemo(() => data?.results ?? [], [data])
  const columns = [
    { field: 'queue_number', name: t('quality.millings.columns.partita'), width: '100px', render: (number) => <strong>#{number}</strong> },
    { field: 'customer_number', name: t('quality.millings.columns.customer'), width: '120px', render: (value) => value ?? '—' },
    { field: 'started_at', name: t('quality.millings.columns.started_at'), render: (value) => formatDateTime(value) },
    { field: 'completed_at', name: t('quality.millings.columns.completed_at'), render: (value) => (value ? formatDateTime(value) : t('quality.millings.running')) },
    { field: 'line', name: t('quality.millings.columns.line'), render: (line) => (line ? line.code : '—') },
    {
      field: 'cold_status', name: t('quality.millings.columns.status'),
      render: (value, item) => <EuiBadge color={STATUS_COLORS[value]} data-test-subj={`quality-milling-status-${item.batch_id}`}>{t(`quality.cold_status.${value}`)}</EuiBadge>,
    },
    { field: 'cold_max_c', name: t('quality.millings.columns.max'), render: (value) => celsiusLabel(value) },
    { field: 'allowed_flags', name: t('quality.millings.allowed'), render: (flags) => flagsText(t, flags) },
    {
      name: t('quality.actions'),
      render: (item) => (
        <EuiButtonEmpty size="s" iconType="inspect" onClick={() => setOpen(item.batch_id)} css={target} data-test-subj={`quality-milling-open-${item.batch_id}`}>
          {t('quality.millings.open')}
        </EuiButtonEmpty>
      ),
    },
  ]

  return (
    <div data-test-subj="quality-millings">
      <EuiText size="s" color="subdued"><p>{t('quality.millings.description')}</p></EuiText>
      <EuiSpacer size="m" />
      <EuiFlexGroup gutterSize="m" alignItems="flexEnd" responsive={false}>
        <EuiFlexItem grow={false} style={{ minWidth: 220 }}>
          <EuiFormRow label={t('quality.millings.columns.status')}>
            <EuiSelect value={status} onChange={(event) => { setStatus(event.target.value); setPage(0) }} css={target}
              options={[{ value: '', text: t('quality.millings.any_status') }, ...COLD_STATUSES.map((value) => ({ value, text: t(`quality.cold_status.${value}`) }))]}
              data-test-subj="quality-millings-status" />
          </EuiFormRow>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="quality-millings-error">
            <EuiButton size="s" color="danger" onClick={() => load()} css={target} data-test-subj="quality-millings-retry">{t('quality.retry')}</EuiButton>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      {!error && data && items.length === 0 ? (
        <EuiEmptyPrompt iconType="visGauge" title={<h3>{t('quality.millings.empty')}</h3>} data-test-subj="quality-millings-empty" />
      ) : (
        <EuiBasicTable
          tableCaption={t('quality.millings.caption')}
          items={items}
          columns={columns}
          loading={loading}
          rowProps={(item) => ({ 'data-test-subj': `quality-milling-row-${item.batch_id}` })}
          pagination={{ pageIndex: page, pageSize, totalItemCount: data?.count ?? 0, pageSizeOptions: [25, 50, 100] }}
          onChange={({ page: next }) => {
            if (next) {
              setPage(next.index)
              setPageSize(next.size)
            }
          }}
          data-test-subj="quality-millings-table"
        />
      )}
      {open && <MillingFlyout batchId={open} user={user} onClose={() => { setOpen(null); load() }} />}
    </div>
  )
}
