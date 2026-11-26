import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSelect,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime, formatKg, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import useStockTanks from '../stock/useStockTanks'
import SianReasonModal from '../sian/SianReasonModal'
import { useIdempotentSend } from '../sian/sianApi'
import SampleFlyout from './SampleFlyout'
import { PAGE_SIZE, PURPOSES, listQuery, ownerLabel, paths, qualityErrorText } from './qualityApi'

// The subject of a sample as the list shows it: the tank and its owner, the partita, the lot
export function subjectText(t, sample) {
  if (sample.subject === 'tank') return `${sample.tank?.code ?? '—'} · ${ownerLabel(sample.owner, sample.is_mill, t)}`
  if (sample.subject === 'partita') return t('quality.samples.partita', { number: sample.ticket?.queue_number ?? '—' })
  return t('quality.samples.lot', { code: sample.bottling_run?.lot_code ?? '—' })
}

// The shipping of a sample (`quality-sample-shipment-modal`): the laboratory and the day it was
// sent. `onConfirm()` returns a Promise: its error shows here and the modal stays open.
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
    <EuiModal onClose={onCancel} data-test-subj="quality-sample-shipment-modal">
      <EuiModalHeader><EuiModalHeaderTitle>{t('quality.samples.ship_title', { code: sample.code })}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s"><p>{t('quality.samples.ship_help')}</p></EuiText>
        <EuiSpacer size="s" />
        <EuiFormRow label={t('quality.samples.fields.laboratory')}>
          <EuiSelect value={value.laboratory_id} onChange={(event) => onChange((previous) => ({ ...previous, laboratory_id: event.target.value }))}
            options={[{ value: '', text: '—' }, ...laboratories.filter((item) => item.is_active).map((item) => ({ value: String(item.id), text: item.name }))]}
            data-test-subj="quality-sample-shipment-laboratory" />
        </EuiFormRow>
        <EuiFormRow label={t('quality.samples.fields.sent_to_lab_on')}>
          <EuiFieldText type="date" max={millToday()} value={value.sent_to_lab_on}
            onChange={(event) => onChange((previous) => ({ ...previous, sent_to_lab_on: event.target.value }))}
            data-test-subj="quality-sample-shipment-day" />
        </EuiFormRow>
        {error && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="quality-sample-shipment-error" />
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onCancel} data-test-subj="quality-sample-shipment-cancel">{t('quality.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={!value.laboratory_id} onClick={confirm} data-test-subj="quality-sample-shipment-confirm">
            {t('quality.save')}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

// The tab "Campioni" (`quality-tab-samples`; §1.2 "Campionamento"): the samples, newest first
// (`quality-samples-table`, rows `quality-sample-row-<code>`), filtered by tank
// (`quality-samples-tank`), purpose (`quality-samples-purpose`) and state
// (`quality-samples-voided`). "Nuovo campione" (`quality-sample-new`, can(user, 'quality.write'))
// opens the SampleFlyout; "Spedizione" (`quality-sample-ship-<id>`) records the laboratory and the
// shipping day; "Storna" (`quality-sample-void-<id>`) voids a sample without live analyses, with a
// reason (409 sample_has_analyses). A failed read is an error, never "no sample".
// Props: { user, laboratories }
export default function SamplesTab({ user, laboratories = [] }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
    setFilters((previous) => ({ ...previous, [name]: event.target.value }))
    setPage(0)
  }

  const voidSample = async ({ reason }) => {
    const sample = voiding
    try {
      await sender.send(`void-sample:${sample.id}`, (idempotencyKey) => apiFetch(paths.sampleVoid(sample.id), { method: 'POST', body: { reason }, idempotencyKey }))
    } catch (err) {
      throw new Error(qualityErrorText(err, 'quality.samples.void_failed'))
    }
    setVoiding(null)
    addToast({ title: t('quality.samples.void_done', { code: sample.code }), color: 'success' })
    load()
  }

  const ship = async () => {
    const sample = shipping
    const body = { laboratory_id: shipment.laboratory_id ? Number(shipment.laboratory_id) : null, sent_to_lab_on: shipment.sent_to_lab_on || null }
    try {
      await sender.send(`ship-sample:${sample.id}:${JSON.stringify(body)}`, (idempotencyKey) => apiFetch(paths.sample(sample.id), { method: 'PATCH', body, idempotencyKey }))
    } catch (err) {
      throw new Error(qualityErrorText(err, 'quality.samples.ship_failed'))
    }
    setShipping(null)
    addToast({ title: t('quality.samples.ship_done', { code: sample.code }), color: 'success' })
    load()
  }

  const items = useMemo(() => data?.results ?? [], [data])
  const columns = [
    { field: 'code', name: t('quality.samples.columns.code'), width: '110px', render: (code) => <strong>{code}</strong> },
    { field: 'sampled_at', name: t('quality.samples.columns.sampled_at'), width: '140px', render: (value) => formatDateTime(value) },
    { field: 'subject', name: t('quality.samples.columns.subject'), render: (_value, sample) => <span data-test-subj={`quality-sample-subject-${sample.id}`}>{subjectText(t, sample)}</span> },
    { field: 'purpose', name: t('quality.samples.columns.purpose'), render: (purpose) => t(`quality.purposes.${purpose}`) },
    { field: 'represented_kg', name: t('quality.samples.columns.kg'), width: '110px', render: (kg) => (kg ? formatKg(kg) : '—') },
    {
      field: 'laboratory', name: t('quality.samples.columns.laboratory'),
      render: (laboratory, sample) => (
        <span data-test-subj={`quality-sample-lab-${sample.id}`}>
          {laboratory ? laboratory.name : '—'}{sample.sent_to_lab_on ? ` · ${t('quality.samples.sent_on', { day: sample.sent_to_lab_on })}` : ''}
        </span>
      ),
    },
    {
      field: 'analyses', name: t('quality.samples.columns.analyses'), width: '110px',
      render: (analyses, sample) => (sample.voided
        ? <EuiBadge color="default" data-test-subj={`quality-sample-voided-${sample.id}`}>{t('quality.voided')}</EuiBadge>
        : <span data-test-subj={`quality-sample-analyses-${sample.id}`}>{(analyses ?? []).filter((item) => !item.voided).length}</span>),
    },
    {
      name: t('quality.actions'), width: '220px',
      render: (sample) => (canWrite && !sample.voided ? (
        <OnlineOnly showReason={false}>
          <EuiFlexGroup gutterSize="xs" responsive={false}>
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty size="s" iconType="exportAction" css={target} onClick={() => {
                setShipment({ laboratory_id: sample.laboratory ? String(sample.laboratory.id) : '', sent_to_lab_on: sample.sent_to_lab_on ?? millToday() })
                setShipping(sample)
              }} data-test-subj={`quality-sample-ship-${sample.id}`}>{t('quality.samples.ship')}</EuiButtonEmpty>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty size="s" color="danger" iconType="cross" css={target} onClick={() => setVoiding(sample)}
                data-test-subj={`quality-sample-void-${sample.id}`}>{t('quality.void')}</EuiButtonEmpty>
            </EuiFlexItem>
          </EuiFlexGroup>
        </OnlineOnly>
      ) : null),
    },
  ]

  return (
    <div data-test-subj="quality-samples">
      <EuiFlexGroup gutterSize="m" alignItems="flexEnd" wrap responsive={false}>
        <EuiFlexItem grow={false} style={{ minWidth: 200 }}>
          <EuiFormRow label={t('quality.samples.filters.tank')}>
            <EuiSelect value={filters.tank_id} onChange={setFilter('tank_id')} css={target}
              options={[{ value: '', text: t('quality.samples.filters.all_tanks') }, ...tanks.map((tank) => ({ value: String(tank.id), text: tank.code }))]}
              data-test-subj="quality-samples-tank" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false} style={{ minWidth: 200 }}>
          <EuiFormRow label={t('quality.samples.filters.purpose')}>
            <EuiSelect value={filters.purpose} onChange={setFilter('purpose')} css={target}
              options={[{ value: '', text: t('quality.samples.filters.any_purpose') }, ...PURPOSES.map((value) => ({ value, text: t(`quality.purposes.${value}`) }))]}
              data-test-subj="quality-samples-purpose" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false} style={{ minWidth: 160 }}>
          <EuiFormRow label={t('quality.samples.filters.state')}>
            <EuiSelect value={filters.voided} onChange={setFilter('voided')} css={target}
              options={['false', 'true', 'all'].map((value) => ({ value, text: t(`quality.samples.filters.voided_${value}`) }))}
              data-test-subj="quality-samples-voided" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem />
        {canWrite && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plusInCircle" onClick={() => setCreating(true)} css={target} data-test-subj="quality-sample-new">
                {t('quality.samples.new')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="quality-samples-error">
            <EuiButton size="s" color="danger" onClick={() => load()} css={target} data-test-subj="quality-samples-retry">{t('quality.retry')}</EuiButton>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      {!error && data && items.length === 0 ? (
        <EuiEmptyPrompt iconType="beaker" title={<h3>{t('quality.samples.empty')}</h3>} data-test-subj="quality-samples-empty" />
      ) : (
        <EuiBasicTable
          tableCaption={t('quality.samples.caption')}
          items={items}
          columns={columns}
          loading={loading}
          rowProps={(sample) => ({ 'data-test-subj': `quality-sample-row-${sample.code}` })}
          pagination={{ pageIndex: page, pageSize, totalItemCount: data?.count ?? 0, pageSizeOptions: [25, 50, 100] }}
          onChange={({ page: next }) => {
            if (next) {
              setPage(next.index)
              setPageSize(next.size)
            }
          }}
          data-test-subj="quality-samples-table"
        />
      )}
      {creating && (
        <SampleFlyout laboratories={laboratories} onClose={() => setCreating(false)} onDone={(sample) => {
          setCreating(false)
          addToast({ title: t('quality.samples.done', { code: sample.code }), color: 'success' })
          load()
        }} />
      )}
      {voiding && (
        <SianReasonModal title={t('quality.samples.void_title', { code: voiding.code })} description={t('quality.samples.void_help')}
          confirmText={t('quality.void')} danger testSubj="quality-sample-void" onConfirm={voidSample} onCancel={() => setVoiding(null)} />
      )}
      {shipping && (
        <ShipmentModal sample={shipping} laboratories={laboratories} value={shipment} onChange={setShipment} onConfirm={ship}
          onCancel={() => setShipping(null)} />
      )}
    </div>
  )
}
