import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, NativeSelect, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconEye, IconRefresh, IconX } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DateField, DecimalInput, DetailList, EmptyState, ErrorAlert, FormDrawer, ReasonModal, StatusBadge, notify } from '../../ui'
import { useIdempotentSend } from '../sian/sianApi'
import { COLD_STATUSES, PAGE_SIZE, POINTS, REASON_MAX, REASON_MIN, celsiusLabel, celsiusText, codeText, listQuery, paths, qualityErrorText } from './qualityApi'

const STATUS_TONES = Object.freeze({ eligible: 'success', not_eligible: 'danger' })
const statusBadge = (status, props = {}) => (
  <StatusBadge tone={STATUS_TONES[status]} variant={STATUS_TONES[status] ? 'light' : 'outline'} {...props} />
)

// A reading by hand (POST /quality/temperature-readings/) from the form, null while incomplete:
// the milling, the point, the moment (a local day and time; a day without a time: now when it is
// today, noon of another day, the server's rule) and the degrees (one decimal, −5…60). The line
// only with `lineNeeded`: the server takes the milling's own, or the only active one.
export function readingBody(batchId, form, lineNeeded = false) {
  const celsius = celsiusText(form.celsius)
  if (!batchId || !celsius || !POINTS.includes(form.point) || !form.day) return null
  if (lineNeeded && !form.line) return null
  const body = { milling_batch_id: batchId, point: form.point, celsius, measured_at: form.time ? `${form.day}T${form.time}:00` : form.day }
  if (lineNeeded) body.line_id = Number(form.line)
  return body
}

const flagsText = (t, flags) => {
  if (flags?.first_cold_pressing) return t('quality.cold.first_cold_pressing')
  if (flags?.cold_extraction) return t('quality.cold.cold_extraction')
  return t('quality.cold.none')
}

// The detail of a milling: its eligibility to the "a freddo" (saved and as it would be now, with
// the reasons), its readings (voided with a reason), a reading by hand and "Ricalcola" after the
// line or the declaration changed.
function MillingFlyout({ batchId, user, onClose }) {
  const { t } = useTranslation()
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState({ line: '', point: 'malaxer_paste', day: millToday(), time: '', celsius: '' })
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [lines, setLines] = useState(null)
  const [linesError, setLinesError] = useState('')
  const [lineError, setLineError] = useState('')
  const [voiding, setVoiding] = useState(null)
  const sender = useIdempotentSend()
  const canWrite = can(user, 'quality.write')
  const setField = (name) => (value) => setForm((previous) => ({ ...previous, [name]: value }))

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

  // the detail names no line when the milling has none and the mill has not exactly one active
  const lineNeeded = canWrite && Boolean(detail) && !detail.line
  const loadLines = useCallback(async (signal) => {
    try {
      setLines(await apiFetch(`${paths.lines}?active=true`, { signal }))
      setLinesError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setLinesError(qualityErrorText(err, 'quality.millings.lines_failed'))
    }
  }, [])
  useEffect(() => {
    if (!lineNeeded) return undefined
    const controller = new AbortController()
    loadLines(controller.signal)
    return () => controller.abort()
  }, [lineNeeded, loadLines])

  const body = readingBody(batchId, form, lineNeeded)
  const record = async () => {
    if (busy || !body) return
    setBusy(true)
    setFormError('')
    setLineError('')
    try {
      await sender.send(`reading:${JSON.stringify(body)}`, (idempotencyKey) => apiFetch(paths.readings, { method: 'POST', body, idempotencyKey }))
      setForm((previous) => ({ ...previous, celsius: '' }))
      notify.success(t('quality.millings.reading_done'))
      load()
    } catch (err) {
      const text = qualityErrorText(err, 'quality.millings.reading_failed')
      if (err instanceof ApiError && err.data?.field === 'line_id') {
        setLineError(text)
        // the active lines changed since the detail was read: read it again, the field appears
        if (!lineNeeded) load()
      } else {
        setFormError(text)
      }
    } finally {
      setBusy(false)
    }
  }

  const evaluate = async () => {
    try {
      setDetail(await apiFetch(paths.millingEvaluate(batchId), { method: 'POST' }))
    } catch (err) {
      notify.error(qualityErrorText(err, 'quality.millings.evaluate_failed'))
    }
  }

  const voidReading = async (reason) => {
    const reading = voiding
    try {
      await sender.send(`void-reading:${reading.id}`, (idempotencyKey) => apiFetch(paths.readingVoid(reading.id), { method: 'POST', body: { reason }, idempotencyKey }))
    } catch (err) {
      throw qualityErrorText(err, 'quality.millings.void_failed')
    }
    setVoiding(null)
    load()
  }

  const readingColumns = [
    { field: 'measured_at', name: t('quality.millings.columns.measured_at'), render: (value) => formatDateTime(value) },
    { field: 'point', name: t('quality.millings.columns.point'), render: (point) => t(`quality.points.${point}`) },
    { field: 'celsius', name: t('quality.millings.columns.celsius'), align: 'right', render: (value, reading) => <span data-test-subj={`quality-reading-celsius-${reading.id}`}>{celsiusLabel(value)}</span> },
    { field: 'source', name: t('quality.millings.columns.source'), render: (source) => t(`quality.sources.${source}`) },
    {
      name: t('quality.actions'), hideable: false,
      render: (reading) => (reading.voided ? <StatusBadge>{t('quality.voided')}</StatusBadge> : (canWrite ? (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" size="xs" color="red" leftSection={<IconX size={14} />} onClick={() => setVoiding(reading)}
            data-test-subj={`quality-reading-void-${reading.id}`}>{t('quality.void')}</Button>
        </OnlineOnly>
      ) : null)),
    },
  ]
  const celsiusInvalid = form.celsius !== '' && !celsiusText(form.celsius)

  return (
    <FormDrawer title={t('quality.millings.detail_title', { number: detail?.queue_number ?? '…' })} onClose={onClose} data-test-subj="quality-milling-flyout">
      <ErrorAlert error={error} data-test-subj="quality-milling-error" />
      {detail && (
        <>
          <DetailList items={[
              [t('quality.millings.columns.line'), detail.line ? `${detail.line.code} · ${t(`quality.systems.${detail.line.extraction_system || 'unset'}`)}` : '—'],
              [t('quality.millings.columns.status'), statusBadge(detail.cold_status, { 'data-test-subj': 'quality-milling-status', children: t(`quality.cold_status.${detail.cold_status}`) })],
              [t('quality.millings.columns.max'), <span key="max" data-test-subj="quality-milling-max">{celsiusLabel(detail.cold_max_c)}</span>],
              [t('quality.millings.allowed'), <span key="allowed" data-test-subj="quality-milling-allowed">{flagsText(t, detail.allowed_flags)}</span>],
              [t('quality.millings.threshold'), celsiusLabel(detail.current.threshold_c)],
            ].map(([title, description]) => ({ title, description }))} />
          {detail.cold_reasons.length > 0 && (
            <Group gap={4} wrap="wrap" data-test-subj="quality-milling-reasons">
              {detail.cold_reasons.map((code) => <StatusBadge key={code} tone="warning">{codeText(code)}</StatusBadge>)}
            </Group>
          )}
          {detail.current.status !== detail.cold_status && (
            <Group gap="xs" wrap="nowrap" data-test-subj="quality-milling-stale">
              <IconRefresh size={16} aria-hidden />
              <Text size="sm">{t('quality.millings.stale', { status: t(`quality.cold_status.${detail.current.status}`) })}</Text>
            </Group>
          )}
          {canWrite && detail.completed_at && (
            <Group>
              <OnlineOnly>
                <Button variant="default" size="xs" leftSection={<IconRefresh size={14} />} onClick={evaluate} data-test-subj="quality-milling-evaluate">{t('quality.millings.evaluate')}</Button>
              </OnlineOnly>
            </Group>
          )}
          <Title order={3} size="h5">{t('quality.millings.readings')}</Title>
          <Box data-test-subj="quality-readings-table">
            <DataTable
              items={detail.readings ?? []}
              columns={readingColumns}
              searchable={false}
              stickyHeader={false}
              caption={t('quality.millings.readings')}
              rowProps={(reading) => ({ 'data-test-subj': `quality-reading-row-${reading.id}` })}
              noItemsMessage={t('quality.millings.no_readings')}
            />
          </Box>
          {canWrite && (
            <>
              <Title order={4} size="h6">{t('quality.millings.new_reading')}</Title>
              <Group gap="sm" align="flex-end" wrap="wrap">
                {lineNeeded && (
                  <NativeSelect label={t('quality.millings.columns.line')} required miw={160} value={form.line}
                    onChange={(event) => { setField('line')(event.currentTarget.value); setLineError('') }}
                    data={[{ value: '', label: t('quality.millings.choose_line') }, ...(lines ?? []).map((line) => ({ value: String(line.id), label: `${line.code} · ${line.name}` }))]}
                    error={lineError || (lines?.length === 0 ? t('quality.millings.no_active_lines') : null)} data-test-subj="quality-reading-line" />
                )}
                <NativeSelect label={t('quality.millings.columns.point')} miw={180} value={form.point} onChange={(event) => setField('point')(event.currentTarget.value)}
                  data={POINTS.map((value) => ({ value, label: t(`quality.points.${value}`) }))} data-test-subj="quality-reading-point" />
                <DateField label={t('quality.millings.day')} max={millToday()} value={form.day} onChange={setField('day')} data-test-subj="quality-reading-day" />
                <TextInput type="time" label={t('quality.millings.time')} description={t('quality.samples.time_help')} value={form.time}
                  onChange={(event) => setField('time')(event.currentTarget.value)} data-test-subj="quality-reading-time" />
                <DecimalInput label={t('quality.millings.columns.celsius')} unit="°C" allowNegative w={110} value={form.celsius} onChange={setField('celsius')}
                  error={celsiusInvalid ? t('quality.millings.celsius_invalid') : null} data-test-subj="quality-reading-celsius" />
                <OnlineOnly>
                  <Button variant="filled" loading={busy} disabled={!body} onClick={record} data-test-subj="quality-reading-save">{t('quality.millings.reading_save')}</Button>
                </OnlineOnly>
              </Group>
              <ErrorAlert error={linesError} onRetry={() => loadLines()} data-test-subj="quality-reading-lines-error" />
              <ErrorAlert error={formError || (lineNeeded ? '' : lineError)} data-test-subj="quality-reading-error" />
            </>
          )}
        </>
      )}
      {voiding && (
        <ReasonModal
          title={t('quality.millings.void_title')}
          description={t('quality.millings.void_help')}
          confirmLabel={t('quality.millings.void_confirm')}
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          testSubj="quality-reading-void"
          onConfirm={voidReading}
          onClose={() => setVoiding(null)}
        />
      )}
    </FormDrawer>
  )
}

// The tab "Moliture e temperature": the millings, newest first, with their eligibility to the
// "a freddo" (below 27 °C, with the declaration and a line whose system allows the mention), the
// highest reading and the mention it allows; filtered by status. A row opens the MillingFlyout.
export default function MillingsTab({ user }) {
  const { t } = useTranslation()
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
      render: (value, item) => statusBadge(value, { 'data-test-subj': `quality-milling-status-${item.batch_id}`, children: t(`quality.cold_status.${value}`) }),
    },
    { field: 'cold_max_c', name: t('quality.millings.columns.max'), align: 'right', render: (value) => celsiusLabel(value) },
    { field: 'allowed_flags', name: t('quality.millings.allowed'), render: (flags) => flagsText(t, flags) },
    {
      name: t('quality.actions'), hideable: false,
      render: (item) => (
        <Button variant="subtle" size="xs" leftSection={<IconEye size={14} />} onClick={() => setOpen(item.batch_id)} data-test-subj={`quality-milling-open-${item.batch_id}`}>
          {t('quality.millings.open')}
        </Button>
      ),
    },
  ]

  return (
    <Stack gap="md" data-test-subj="quality-millings">
      <Group gap="md" align="flex-end">
        <NativeSelect
          label={t('quality.millings.columns.status')}
          miw={220}
          value={status}
          onChange={(event) => { setStatus(event.currentTarget.value); setPage(0) }}
          data={[{ value: '', label: t('quality.millings.any_status') }, ...COLD_STATUSES.map((value) => ({ value, label: t(`quality.cold_status.${value}`) }))]}
          data-test-subj="quality-millings-status"
        />
      </Group>
      {error && (
        <ErrorAlert error={error} data-test-subj="quality-millings-error">
          <Button mt="xs" size="xs" variant="outline" color="red" onClick={() => load()} data-test-subj="quality-millings-retry">{t('quality.retry')}</Button>
        </ErrorAlert>
      )}
      {!(error && items.length === 0) && (
        <Box data-test-subj="quality-millings-table">
          <DataTable
            tableId="quality-millings"
            items={items}
            itemId="batch_id"
            columns={columns}
            loading={loading}
            searchable={false}
            caption={t('quality.millings.caption')}
            noItemsMessage={<EmptyState title={t('quality.millings.empty')} data-test-subj="quality-millings-empty" />}
            rowProps={(item) => ({ 'data-test-subj': `quality-milling-row-${item.batch_id}` })}
            pagination={{ total: data?.count ?? 0, pageIndex: page, pageSize, onChange: (next) => { setPage(next.pageIndex); setPageSize(next.pageSize) } }}
          />
        </Box>
      )}
      {open && <MillingFlyout batchId={open} user={user} onClose={() => { setOpen(null); load() }} />}
    </Stack>
  )
}
