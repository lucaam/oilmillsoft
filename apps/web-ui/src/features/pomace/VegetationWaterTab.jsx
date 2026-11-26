import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCheckbox,
  EuiFieldText,
  EuiFilePicker,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import CustomerComboBox from '../../components/CustomerComboBox'
import { ApiError, apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import ReasonModal from '../credits/ReasonModal'
import { newIdempotencyKey, useSubmissionKeys } from '../credits/creditsApi'
import { PAGE_SIZE, REASON_KINDS, REASON_MIN, WATER, WATER_KINDS, errorText, m3Text, parseM3, writeBody } from './pomaceApi'

const AGE_COLORS = { ok: 'success', warning: 'warning', over: 'danger' }

// The "Acque di vegetazione" tab of the by-products page (docs/specs/parere-ondata-g.md §2.3, §2.4;
// on /byproducts?tab=vegetation_water): the vegetation water in m³ (3 decimals).
// - the containers (`vegwater-containers`, rows `vegwater-container-<code>`) with stock, volume and
//   the FIFO age of the oldest water (`vegwater-age-<code>`: warning from av_storage_warning_days,
//   over the storage limit of L. 574/1996 art. 6 the reconciliation item AV_STORAGE_OVER_30_DAYS;
//   the callout `vegwater-over-callout`); a container without the storage notice to the mayor
//   (art. 6) is marked (`vegwater-storage-notice-missing-<code>`) and warns when it receives water;
//   a container is created and edited in a modal (`vegwater-container-new`,
//   `vegwater-container-edit-<code>`), one is the default of the millings;
// - the movements (`vegwater-movements`): the estimate of each milling (its measure prevails and is
//   dated the milling: `vegwater-measure-<id>`), the exits as waste with EER, FIR and its file
//   (`fir_required`), the losses and the opening balance with a reason, the transfers
//   (`vegwater-transfer-new`), the reversal (`vegwater-reverse-<id>`, stock.adjust); the physical
//   stock never goes below zero, on the day of the movement nor on a later one (409
//   `stock_negative` with the day).
// Contract: { user }; its own data through lib/api.js, writes with can(user, 'byproducts.pomace'),
// reloads on onDataChanged(['pomace.', 'spreading.']).
export default function VegetationWaterTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const submissions = useSubmissionKeys()
  const [containers, setContainers] = useState(null)
  const [movements, setMovements] = useState([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(0)
  const [error, setError] = useState('')
  const [dialog, setDialog] = useState(null)
  const canWrite = can(user, 'byproducts.pomace')
  const canAdjust = can(user, 'stock.adjust')

  const load = useCallback(async () => {
    setError('')
    try {
      const [rows, list] = await Promise.all([apiFetch(WATER.containers), apiFetch(`${WATER.movements}?page=${page + 1}&page_size=${PAGE_SIZE}`)])
      setContainers(rows)
      setMovements(list.results)
      setCount(list.count)
    } catch (err) {
      setError(errorText(err, 'pomace.water.load_failed'))
    }
  }, [page])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['pomace.', 'spreading.'], load), [load])

  const done = (message, warnings = []) => {
    setDialog(null)
    addToast({ title: message, color: warnings.length ? 'warning' : 'success',
      text: warnings.map((warning) => t(`pomace.warnings.${warning.code}`, { ...warning, defaultValue: warning.code })).join(' ') })
    load()
  }

  const reverse = async ({ reason }) => {
    const movement = dialog.movement
    try {
      await submissions.send(`reverse:${movement.id}`, (idempotencyKey) => apiFetch(`${WATER.movements}${movement.id}/reverse/`, {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(errorText(err, 'pomace.reverse_failed'))
    }
    done(t('pomace.reversed'))
  }

  if (error && !containers) {
    return (
      <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="vegwater-load-error">
        <EuiButton size="s" onClick={load} data-test-subj="vegwater-retry">{t('pomace.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!containers) return <EuiSkeletonText lines={6} data-test-subj="vegwater-loading" />

  const over = containers.filter((row) => row.age_state === 'over')
  const containerColumns = [
    {
      field: 'code', name: t('pomace.water.code'),
      render: (code, row) => (
        <span>
          {code}{row.is_default ? <> <EuiBadge color="hollow">{t('pomace.water.default')}</EuiBadge></> : null}
          {/* L. 574/1996 art. 6: the storage is notified to the mayor beforehand */}
          {row.storage_notice_missing ? <> <EuiBadge color="warning" data-test-subj={`vegwater-storage-notice-missing-${code}`}>{t('pomace.water.storage_notice_missing')}</EuiBadge></> : null}
        </span>
      ),
    },
    { field: 'name', name: t('pomace.water.name') },
    { field: 'stock_m3', name: t('pomace.water.stock'), align: 'right', render: (value, row) => <span data-test-subj={`vegwater-stock-${row.code}`}>{m3Text(value)}</span> },
    { field: 'volume_m3', name: t('pomace.water.volume'), align: 'right', render: (value) => m3Text(value) },
    {
      field: 'age_days', name: t('pomace.water.age'),
      render: (age, row) => (age === null ? '—' : (
        <EuiBadge color={AGE_COLORS[row.age_state]} data-test-subj={`vegwater-age-${row.code}`} data-state={row.age_state}>
          {t('pomace.water.age_days', { days: age, since: row.oldest_on })}
        </EuiBadge>
      )),
    },
    { field: 'is_active', name: t('pomace.water.active'), render: (value) => (value ? t('pomace.yes') : t('pomace.no')) },
    { name: t('pomace.columns.actions'), render: (row) => (canWrite ? (
      <OnlineOnly showReason={false}>
        <EuiButtonEmpty size="xs" onClick={() => setDialog({ name: 'container', container: row })} data-test-subj={`vegwater-container-edit-${row.code}`}>
          {t('pomace.water.edit')}
        </EuiButtonEmpty>
      </OnlineOnly>
    ) : null) },
  ]
  const columns = [
    { field: 'occurred_at', name: t('pomace.columns.date'), render: (value) => formatDateTime(value) },
    { field: 'container', name: t('pomace.water.container'), render: (container) => container.code },
    { field: 'kind', name: t('pomace.columns.kind'), render: (kind, row) => (
      <span data-test-subj={`vegwater-kind-${row.id}`}>{t(`pomace.water.kinds.${kind}`)}{kind === 'production' ? ` · ${row.measured ? t('pomace.water.measured') : t('pomace.water.estimated')}` : ''}</span>
    ) },
    { field: 'signed_m3', name: t('pomace.water.m3'), align: 'right', render: (value, row) => <span data-test-subj={`vegwater-m3-${row.id}`}>{m3Text(value)}</span> },
    { name: t('pomace.columns.document'), render: (row) => (row.fir_number ? t('pomace.fir_label', { number: row.fir_number, eer: row.eer_code })
      : (row.ticket ? t('pomace.partita', { number: row.ticket.queue_number }) : (row.reason || '—'))) },
    {
      name: t('pomace.columns.actions'),
      render: (row) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          {canWrite && row.kind === 'production' && !row.measured && !row.reversed_by_id && row.milling_batch_id && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="xs" onClick={() => setDialog({ name: 'movement', measure: row })} data-test-subj={`vegwater-measure-${row.id}`}>
                  {t('pomace.water.measure')}
                </EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
          {canAdjust && row.reversible && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="xs" color="danger" onClick={() => setDialog({ name: 'reverse', movement: row })} data-test-subj={`vegwater-reverse-${row.id}`}>
                  {t('pomace.reverse')}
                </EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
          {row.reversed_by_id && <EuiFlexItem grow={false}><EuiText size="xs" color="subdued">{t('pomace.reversed_label')}</EuiText></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    },
  ]

  return (
    <div data-test-subj="vegwater-tab">
      {over.length > 0 && (
        <>
          <EuiCallOut color="danger" iconType="clock" title={t('pomace.water.over_title')} data-test-subj="vegwater-over-callout">
            <p>{t('pomace.water.over_help', { codes: over.map((row) => row.code).join(', '), days: over[0].storage_max_days })}</p>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem grow={false}><EuiTitle size="xs"><h3>{t('pomace.water.containers')}</h3></EuiTitle></EuiFlexItem>
        {canWrite && (
          <EuiFlexItem grow={false}>
            <EuiFlexGroup gutterSize="s" responsive={false} wrap>
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButton size="s" onClick={() => setDialog({ name: 'container' })} data-test-subj="vegwater-container-new">{t('pomace.water.new_container')}</EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButton size="s" fill onClick={() => setDialog({ name: 'movement' })} isDisabled={!containers.length} data-test-subj="vegwater-movement-new">
                    {t('pomace.water.new_movement')}
                  </EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButton size="s" onClick={() => setDialog({ name: 'transfer' })} isDisabled={containers.length < 2} data-test-subj="vegwater-transfer-new">
                    {t('pomace.water.new_transfer')}
                  </EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      <EuiBasicTable items={containers} columns={containerColumns} noItemsMessage={t('pomace.water.no_containers')}
        rowProps={(row) => ({ 'data-test-subj': `vegwater-container-${row.code}` })} data-test-subj="vegwater-containers" />
      <EuiText size="xs" color="subdued"><p>{t('pomace.water.age_help', { warning: containers[0]?.warning_days ?? 25, max: containers[0]?.storage_max_days ?? 30 })}</p></EuiText>
      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h3>{t('pomace.water.movements')}</h3></EuiTitle>
      <EuiSpacer size="s" />
      <EuiBasicTable items={movements} columns={columns} noItemsMessage={t('pomace.no_movements')}
        rowProps={(row) => ({ 'data-test-subj': `vegwater-movement-row-${row.id}` })}
        pagination={{ pageIndex: page, pageSize: PAGE_SIZE, totalItemCount: count, showPerPageOptions: false }}
        onChange={({ page: next }) => setPage(next.index)} data-test-subj="vegwater-movements" />
      {dialog?.name === 'container' && (
        <ContainerModal container={dialog.container} onClose={() => setDialog(null)} onSaved={() => done(t('pomace.water.container_saved'))} />
      )}
      {dialog?.name === 'movement' && (
        <WaterMovementModal containers={containers} measure={dialog.measure} onClose={() => setDialog(null)}
          onSaved={(movement) => done(t('pomace.water.movement_saved'), movement.warnings)} />
      )}
      {dialog?.name === 'transfer' && (
        <TransferModal containers={containers} onClose={() => setDialog(null)} onSaved={(result) => done(t('pomace.water.transfer_saved'), result.warnings)} />
      )}
      {dialog?.name === 'reverse' && (
        <ReasonModal title={t('pomace.reverse_title')} description={t('pomace.water.reverse_help')} label={t('pomace.reason')} minLength={REASON_MIN}
          confirmText={t('pomace.reverse')} danger testSubj="vegwater-reverse" onConfirm={reverse} onCancel={() => setDialog(null)} />
      )}
    </div>
  )
}

function useSave(onSaved) {
  const keyRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (path, method, body, fallbackKey) => {
    keyRef.current = keyRef.current ?? newIdempotencyKey()
    setBusy(true)
    setError('')
    try {
      const data = await apiFetch(path, { method, body, idempotencyKey: keyRef.current })
      keyRef.current = null
      onSaved?.(data)
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      setError(errorText(err, fallbackKey))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, save, reset: () => { keyRef.current = null } }
}

function Modal({ title, testSubj, busy, error, disabled, onSave, onClose, children }) {
  const { t } = useTranslation()
  return (
    <EuiModal onClose={onClose} data-test-subj={`${testSubj}-modal`}>
      <EuiModalHeader><EuiModalHeaderTitle>{title}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        {children}
        {error && <><EuiSpacer size="s" /><EuiCallOut color="danger" size="s" title={error} data-test-subj={`${testSubj}-error`} /></>}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj={`${testSubj}-cancel`}>{t('pomace.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={disabled} onClick={onSave} data-test-subj={`${testSubj}-save`}>{t('pomace.save')}</EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

function ContainerModal({ container, onClose, onSaved }) {
  const { t } = useTranslation()
  const [form, setForm] = useState({
    code: container?.code ?? '', name: container?.name ?? '', volume_m3: container?.volume_m3 ?? '', comune_code: container?.comune_code ?? '',
    location: container?.location ?? '', storage_notice_ref: container?.storage_notice_ref ?? '',
    storage_notice_date: container?.storage_notice_date ?? '', is_default: container?.is_default ?? false, is_active: container?.is_active ?? true,
  })
  const { busy, error, save, reset } = useSave(onSaved)
  const set = (field) => (value) => { reset(); setForm((previous) => ({ ...previous, [field]: value })) }
  const volume = parseM3(form.volume_m3)
  const invalid = !form.code.trim() || !form.name.trim() || !volume || (form.comune_code && !/^\d{6}$/.test(form.comune_code))
  const submit = () => save(container ? `${WATER.containers}${container.id}/` : WATER.containers, container ? 'PATCH' : 'POST', {
    ...form, code: form.code.trim(), name: form.name.trim(), volume_m3: volume, storage_notice_date: form.storage_notice_date || null,
  }, 'pomace.water.container_failed')
  const text = (field, label, extra = {}) => (
    <EuiFormRow label={label} fullWidth>
      <EuiFieldText fullWidth value={form[field]} onChange={(event) => set(field)(event.target.value)} data-test-subj={`vegwater-container-${field}`} {...extra} />
    </EuiFormRow>
  )
  return (
    <Modal title={container ? t('pomace.water.edit_container', { code: container.code }) : t('pomace.water.new_container')} testSubj="vegwater-container"
      busy={busy} error={error} disabled={invalid} onSave={submit} onClose={onClose}>
      {text('code', t('pomace.water.code'), { maxLength: 16 })}
      {text('name', t('pomace.water.name'), { maxLength: 80 })}
      {text('volume_m3', t('pomace.water.volume'), { inputMode: 'decimal', append: 'm³' })}
      {text('comune_code', t('pomace.water.comune'), { maxLength: 6 })}
      {text('location', t('pomace.water.location'), { maxLength: 200 })}
      {text('storage_notice_ref', t('pomace.water.storage_notice'), { maxLength: 60 })}
      {text('storage_notice_date', t('pomace.water.storage_notice_date'), { type: 'date' })}
      <EuiCheckbox id="vegwater-container-default" label={t('pomace.water.is_default')} checked={form.is_default}
        onChange={(event) => set('is_default')(event.target.checked)} data-test-subj="vegwater-container-is_default" />
      <EuiCheckbox id="vegwater-container-active" label={t('pomace.water.active')} checked={form.is_active}
        onChange={(event) => set('is_active')(event.target.checked)} data-test-subj="vegwater-container-is_active" />
    </Modal>
  )
}

function WaterMovementModal({ containers, measure, onClose, onSaved }) {
  const { t } = useTranslation()
  const [containerId, setContainerId] = useState(String(measure?.container.id ?? containers.find((row) => row.is_default)?.id ?? containers[0]?.id ?? ''))
  const [kind, setKind] = useState(measure ? 'production' : 'waste_exit')
  const [m3, setM3] = useState('')
  const [day, setDay] = useState(millToday())
  const [reason, setReason] = useState('')
  const [counterparty, setCounterparty] = useState('')
  const [carrier, setCarrier] = useState('')
  const [transport, setTransport] = useState('')
  const [eer, setEer] = useState('')
  const [firNumber, setFirNumber] = useState('')
  const [firFile, setFirFile] = useState(null)
  const { busy, error, save, reset } = useSave(onSaved)
  const amount = parseM3(m3)
  const waste = kind === 'waste_exit'
  const needsReason = REASON_KINDS.includes(kind)
  const invalid = !amount || !containerId || (needsReason && reason.trim().length < REASON_MIN)
    || (waste && (!/^\d{6}\*?$/.test(eer.trim()) || !firNumber.trim() || !firFile))
  const changed = (setter) => (value) => { reset(); setter(value) }
  const submit = () => {
    const fields = {
      // a measure is of its milling: the server dates it the completion
      container_id: Number(containerId), kind, m3: amount, ...(!measure && day !== millToday() ? { occurred_at: day } : {}),
      ...(reason.trim() ? { reason: reason.trim() } : {}), ...(measure ? { milling_batch_id: measure.milling_batch_id } : {}),
      ...(waste ? { eer_code: eer.trim(), fir_number: firNumber.trim(), ...(counterparty ? { counterparty_id: Number(counterparty) } : {}),
        ...(carrier.trim() ? { carrier_text: carrier.trim() } : {}), ...(transport.trim() ? { transport_document: transport.trim() } : {}) } : {}),
    }
    return save(WATER.movements, 'POST', writeBody(fields, waste ? { fir_file: firFile } : {}), 'pomace.water.movement_failed')
  }
  return (
    <Modal title={measure ? t('pomace.water.measure_title', { m3: m3Text(measure.m3) }) : t('pomace.water.new_movement')} testSubj="vegwater-movement"
      busy={busy} error={error} disabled={invalid} onSave={submit} onClose={onClose}>
      <EuiFormRow label={t('pomace.water.container')}>
        <EuiSelect options={containers.map((row) => ({ value: String(row.id), text: `${row.code} · ${m3Text(row.stock_m3)}` }))} value={containerId}
          onChange={(event) => changed(setContainerId)(event.target.value)} disabled={Boolean(measure)} data-test-subj="vegwater-movement-container" />
      </EuiFormRow>
      {!measure && (
        <EuiFormRow label={t('pomace.columns.kind')}>
          <EuiSelect options={WATER_KINDS.map((value) => ({ value, text: t(`pomace.water.kinds.${value}`) }))} value={kind}
            onChange={(event) => changed(setKind)(event.target.value)} data-test-subj="vegwater-movement-kind" />
        </EuiFormRow>
      )}
      <EuiFormRow label={t('pomace.water.m3')} isInvalid={m3 !== '' && !amount}>
        <EuiFieldText inputMode="decimal" append="m³" value={m3} onChange={(event) => changed(setM3)(event.target.value)} data-test-subj="vegwater-movement-m3" />
      </EuiFormRow>
      {measure ? (
        <EuiText size="xs" color="subdued"><p data-test-subj="vegwater-movement-measure-date">{t('pomace.water.measure_date', { when: formatDateTime(measure.occurred_at) })}</p></EuiText>
      ) : (
        <EuiFormRow label={t('pomace.exit.date')} helpText={t('pomace.water.date_help')}>
          <EuiFieldText type="date" value={day} max={millToday()} onChange={(event) => changed(setDay)(event.target.value)} data-test-subj="vegwater-movement-date" />
        </EuiFormRow>
      )}
      {waste && (
        <>
          <EuiCallOut size="s" color="warning" iconType="warning" title={t('pomace.exit.waste_title')}><p>{t('pomace.water.waste_help')}</p></EuiCallOut>
          <EuiFormRow label={t('pomace.exit.eer')}>
            <EuiFieldText value={eer} maxLength={7} onChange={(event) => changed(setEer)(event.target.value)} data-test-subj="vegwater-movement-eer" />
          </EuiFormRow>
          <EuiFormRow label={t('pomace.exit.fir_number')}>
            <EuiFieldText value={firNumber} maxLength={40} onChange={(event) => changed(setFirNumber)(event.target.value)} data-test-subj="vegwater-movement-fir-number" />
          </EuiFormRow>
          <EuiFormRow label={t('pomace.exit.fir_file')}>
            <EuiFilePicker accept="application/pdf,image/png,image/jpeg,application/xml" initialPromptText={t('pomace.choose_file')}
              onChange={(files) => changed(setFirFile)(files?.[0] ?? null)} data-test-subj="vegwater-movement-fir-file" />
          </EuiFormRow>
          <EuiFormRow label={t('pomace.exit.counterparty')} helpText={t('pomace.optional')}>
            <CustomerComboBox value={counterparty} onChange={(value) => changed(setCounterparty)(value ? String(value) : '')} data-test-subj="vegwater-movement-counterparty" />
          </EuiFormRow>
          <EuiFormRow label={t('pomace.exit.carrier')} helpText={t('pomace.optional')}>
            <EuiFieldText value={carrier} maxLength={200} onChange={(event) => changed(setCarrier)(event.target.value)} data-test-subj="vegwater-movement-carrier" />
          </EuiFormRow>
          <EuiFormRow label={t('pomace.water.transport_document')} helpText={t('pomace.optional')}>
            <EuiFieldText value={transport} maxLength={60} onChange={(event) => changed(setTransport)(event.target.value)} data-test-subj="vegwater-movement-transport" />
          </EuiFormRow>
        </>
      )}
      <EuiFormRow label={t('pomace.reason')} helpText={`${needsReason ? t('pomace.reason_min', { min: REASON_MIN }) : t('pomace.optional')} ${t('credits.no_personal_data')}`}>
        <EuiFieldText maxLength={200} value={reason} onChange={(event) => changed(setReason)(event.target.value)} data-test-subj="vegwater-movement-reason" />
      </EuiFormRow>
    </Modal>
  )
}

function TransferModal({ containers, onClose, onSaved }) {
  const { t } = useTranslation()
  const [from, setFrom] = useState(String(containers[0]?.id ?? ''))
  const [to, setTo] = useState(String(containers[1]?.id ?? ''))
  const [m3, setM3] = useState('')
  const { busy, error, save, reset } = useSave(onSaved)
  const amount = parseM3(m3)
  const options = containers.map((row) => ({ value: String(row.id), text: `${row.code} · ${m3Text(row.stock_m3)}` }))
  return (
    <Modal title={t('pomace.water.new_transfer')} testSubj="vegwater-transfer" busy={busy} error={error} disabled={!amount || from === to}
      onSave={() => save(WATER.transfers, 'POST', { from_container_id: Number(from), to_container_id: Number(to), m3: amount }, 'pomace.water.transfer_failed')}
      onClose={onClose}>
      <EuiFormRow label={t('pomace.water.from')}>
        <EuiSelect options={options} value={from} onChange={(event) => { reset(); setFrom(event.target.value) }} data-test-subj="vegwater-transfer-from" />
      </EuiFormRow>
      <EuiFormRow label={t('pomace.water.to')}>
        <EuiSelect options={options} value={to} onChange={(event) => { reset(); setTo(event.target.value) }} data-test-subj="vegwater-transfer-to" />
      </EuiFormRow>
      <EuiFormRow label={t('pomace.water.m3')} isInvalid={m3 !== '' && !amount}>
        <EuiFieldText inputMode="decimal" append="m³" value={m3} onChange={(event) => { reset(); setM3(event.target.value) }} data-test-subj="vegwater-transfer-m3" />
      </EuiFormRow>
    </Modal>
  )
}
