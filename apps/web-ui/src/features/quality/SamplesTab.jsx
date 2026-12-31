import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Modal, NativeSelect, Stack, Text } from '@mantine/core'
import { IconPlus, IconSend, IconX } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDate, formatDateTime, formatKg, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DateField, EmptyState, ErrorAlert, ReasonModal, StatusBadge, notify } from '../../ui'
import useStockTanks from '../stock/useStockTanks'
import { useIdempotentSend } from '../sian/sianApi'
import SampleFlyout from './SampleFlyout'
import { PAGE_SIZE, PURPOSES, REASON_MAX, REASON_MIN, listQuery, ownerLabel, paths, qualityErrorText } from './qualityApi'

// The subject of a sample as the list shows it: the tank and its owner, the partita, the lot
export function subjectText(t, sample) {
  if (sample.subject === 'tank') return `${sample.tank?.code ?? '—'} · ${ownerLabel(sample.owner, sample.is_mill, t)}`
  if (sample.subject === 'partita') return t('quality.samples.partita', { number: sample.ticket?.queue_number ?? '—' })
  return t('quality.samples.lot', { code: sample.bottling_run?.lot_code ?? '—' })
}

// The shipping of a sample: the laboratory and the day it was sent. `onConfirm()` returns a
// Promise: its error shows here and the modal stays open.
function ShipmentModal({ sample, laboratories, value, onChange, onConfirm, onCancel }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const confirm = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await onConfirm()
    } catch (err) {
      setError(err?.message || String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal opened onClose={busy ? () => {} : onCancel} title={t('quality.samples.ship_title', { code: sample.code })}
      attributes={{ content: { 'data-test-subj': 'quality-sample-shipment-modal' } }}>
      <Stack gap="md">
        <Text size="sm">{t('quality.samples.ship_help')}</Text>
        <NativeSelect
          label={t('quality.samples.fields.laboratory')}
          value={value.laboratory_id}
          onChange={(event) => {
            const next = event.currentTarget.value
            onChange((previous) => ({ ...previous, laboratory_id: next }))
          }}
          data={[{ value: '', label: '—' }, ...laboratories.filter((item) => item.is_active).map((item) => ({ value: String(item.id), label: item.name }))]}
          data-test-subj="quality-sample-shipment-laboratory"
        />
        <DateField
          label={t('quality.samples.fields.sent_to_lab_on')}
          max={millToday()}
          value={value.sent_to_lab_on}
          onChange={(next) => onChange((previous) => ({ ...previous, sent_to_lab_on: next }))}
          data-test-subj="quality-sample-shipment-day"
        />
        <ErrorAlert error={error} data-test-subj="quality-sample-shipment-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onCancel} disabled={busy} data-test-subj="quality-sample-shipment-cancel">{t('quality.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={busy} disabled={!value.laboratory_id} onClick={confirm} data-test-subj="quality-sample-shipment-confirm">
              {t('quality.samples.ship_save')}
            </Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}

// The tab "Campioni": the samples, newest first, filtered by tank, purpose and state. "Nuovo
// campione" (can(user, 'quality.write')) opens the SampleFlyout; "Spedizione" records the
// laboratory and the shipping day; "Storna" voids a sample without live analyses, with a reason
// (409 sample_has_analyses). A failed read is an error, never "no sample".
export default function SamplesTab({ user, laboratories = [] }) {
  const { t } = useTranslation()
  const { tanks } = useStockTanks()
  const [filters, setFilters] = useState({ tank_id: '', purpose: '', voided: 'false' })
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [voiding, setVoiding] = useState(null)
  const [shipping, setShipping] = useState(null)
  const [shipment, setShipment] = useState({ laboratory_id: '', sent_to_lab_on: '' })
  const sender = useIdempotentSend()
  const canWrite = can(user, 'quality.write')

  const load = useCallback(async (signal) => {
    setLoading(true)
    try {
      setData(await apiFetch(`${paths.samples}?${listQuery(filters, { page, pageSize })}`, { signal }))
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(qualityErrorText(err, 'quality.samples.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [filters, page, pageSize])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => onDataChanged(['quality.'], () => load()), [load])

  const setFilter = (name) => (event) => {
    const { value } = event.currentTarget
    setFilters((previous) => ({ ...previous, [name]: value }))
    setPage(0)
  }

  const voidSample = async (reason) => {
    const sample = voiding
    try {
      await sender.send(`void-sample:${sample.id}`, (idempotencyKey) => apiFetch(paths.sampleVoid(sample.id), { method: 'POST', body: { reason }, idempotencyKey }))
    } catch (err) {
      throw qualityErrorText(err, 'quality.samples.void_failed')
    }
    setVoiding(null)
    notify.success(t('quality.samples.void_done', { code: sample.code }))
    load()
  }

  const ship = async () => {
    const sample = shipping
    const body = { laboratory_id: shipment.laboratory_id ? Number(shipment.laboratory_id) : null, sent_to_lab_on: shipment.sent_to_lab_on || null }
    try {
      await sender.send(`ship-sample:${sample.id}:${JSON.stringify(body)}`, (idempotencyKey) => apiFetch(paths.sample(sample.id), { method: 'PATCH', body, idempotencyKey }))
    } catch (err) {
      throw new Error(qualityErrorText(err, 'quality.samples.ship_failed'), { cause: err })
    }
    setShipping(null)
    notify.success(t('quality.samples.ship_done', { code: sample.code }))
    load()
  }

  const items = useMemo(() => data?.results ?? [], [data])
  const columns = [
    { field: 'code', name: t('quality.samples.columns.code'), width: '110px', render: (code) => <strong>{code}</strong> },
    { field: 'sampled_at', name: t('quality.samples.columns.sampled_at'), width: '140px', render: (value) => formatDateTime(value) },
    { field: 'subject', name: t('quality.samples.columns.subject'), render: (_value, sample) => <span data-test-subj={`quality-sample-subject-${sample.id}`}>{subjectText(t, sample)}</span> },
    { field: 'purpose', name: t('quality.samples.columns.purpose'), render: (purpose) => t(`quality.purposes.${purpose}`) },
    { field: 'represented_kg', name: t('quality.samples.columns.kg'), width: '110px', align: 'right', render: (kg) => (kg ? formatKg(kg) : '—') },
    {
      field: 'laboratory', name: t('quality.samples.columns.laboratory'),
      render: (laboratory, sample) => (
        <span data-test-subj={`quality-sample-lab-${sample.id}`}>
          {laboratory ? laboratory.name : '—'}{sample.sent_to_lab_on ? ` · ${t('quality.samples.sent_on', { day: formatDate(sample.sent_to_lab_on) })}` : ''}
        </span>
      ),
    },
    {
      field: 'analyses', name: t('quality.samples.columns.analyses'), width: '110px',
      render: (analyses, sample) => (sample.voided
        ? <StatusBadge data-test-subj={`quality-sample-voided-${sample.id}`}>{t('quality.voided')}</StatusBadge>
        : <span data-test-subj={`quality-sample-analyses-${sample.id}`}>{(analyses ?? []).filter((item) => !item.voided).length}</span>),
    },
    {
      name: t('quality.actions'), hideable: false, width: '220px',
      render: (sample) => (canWrite && !sample.voided ? (
        <Group gap={4} wrap="nowrap">
          <OnlineOnly showReason={false}>
            <Button variant="subtle" size="xs" leftSection={<IconSend size={14} />} onClick={() => {
              setShipment({ laboratory_id: sample.laboratory ? String(sample.laboratory.id) : '', sent_to_lab_on: sample.sent_to_lab_on ?? millToday() })
              setShipping(sample)
            }} data-test-subj={`quality-sample-ship-${sample.id}`}>{t('quality.samples.ship')}</Button>
          </OnlineOnly>
          <OnlineOnly showReason={false}>
            <Button variant="subtle" size="xs" color="red" leftSection={<IconX size={14} />} onClick={() => setVoiding(sample)}
              data-test-subj={`quality-sample-void-${sample.id}`}>{t('quality.void')}</Button>
          </OnlineOnly>
        </Group>
      ) : null),
    },
  ]

  return (
    <Stack gap="md" data-test-subj="quality-samples">
      <Group gap="md" align="flex-end" wrap="wrap">
        <NativeSelect
          label={t('quality.samples.filters.tank')}
          miw={200}
          value={filters.tank_id}
          onChange={setFilter('tank_id')}
          data={[{ value: '', label: t('quality.samples.filters.all_tanks') }, ...tanks.map((tank) => ({ value: String(tank.id), label: tank.code }))]}
          data-test-subj="quality-samples-tank"
        />
        <NativeSelect
          label={t('quality.samples.filters.purpose')}
          miw={200}
          value={filters.purpose}
          onChange={setFilter('purpose')}
          data={[{ value: '', label: t('quality.samples.filters.any_purpose') }, ...PURPOSES.map((value) => ({ value, label: t(`quality.purposes.${value}`) }))]}
          data-test-subj="quality-samples-purpose"
        />
        <NativeSelect
          label={t('quality.samples.filters.state')}
          miw={160}
          value={filters.voided}
          onChange={setFilter('voided')}
          data={['false', 'true', 'all'].map((value) => ({ value, label: t(`quality.samples.filters.voided_${value}`) }))}
          data-test-subj="quality-samples-voided"
        />
        <Box flex={1} />
        {canWrite && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)} data-test-subj="quality-sample-new">
              {t('quality.samples.new')}
            </Button>
          </OnlineOnly>
        )}
      </Group>
      {error && (
        <ErrorAlert error={error} data-test-subj="quality-samples-error">
          <Button mt="xs" size="xs" variant="outline" color="red" onClick={() => load()} data-test-subj="quality-samples-retry">{t('quality.retry')}</Button>
        </ErrorAlert>
      )}
      {!(error && items.length === 0) && (
        <Box data-test-subj="quality-samples-table">
          <DataTable
            tableId="quality-samples"
            items={items}
            columns={columns}
            loading={loading}
            searchable={false}
            caption={t('quality.samples.caption')}
            noItemsMessage={<EmptyState title={t('quality.samples.empty')} data-test-subj="quality-samples-empty" />}
            rowProps={(sample) => ({ 'data-test-subj': `quality-sample-row-${sample.code}` })}
            pagination={{ total: data?.count ?? 0, pageIndex: page, pageSize, onChange: (next) => { setPage(next.pageIndex); setPageSize(next.pageSize) } }}
          />
        </Box>
      )}
      {creating && (
        <SampleFlyout laboratories={laboratories} onClose={() => setCreating(false)} onDone={(sample) => {
          setCreating(false)
          notify.success(t('quality.samples.done', { code: sample.code }))
          load()
        }} />
      )}
      {voiding && (
        <ReasonModal
          title={t('quality.samples.void_title', { code: voiding.code })}
          description={t('quality.samples.void_help')}
          confirmLabel={t('quality.samples.void_confirm')}
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          testSubj="quality-sample-void"
          onConfirm={voidSample}
          onClose={() => setVoiding(null)}
        />
      )}
      {shipping && (
        <ShipmentModal sample={shipping} laboratories={laboratories} value={shipment} onChange={setShipment} onConfirm={ship}
          onCancel={() => setShipping(null)} />
      )}
    </Stack>
  )
}
