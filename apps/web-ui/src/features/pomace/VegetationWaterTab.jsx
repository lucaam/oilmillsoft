import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Box, Button, Checkbox, FileInput, Group, NativeSelect, Pagination, Skeleton, Stack, Text, TextInput, Title, Tooltip, VisuallyHidden } from '@mantine/core'
import { IconAlertTriangle, IconCircleX, IconDownload, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, apiFetch, fetchPage, onDataChanged } from '../../lib/api'
import { formatDate, formatDateTime, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, DataTable, DateField, DecimalInput, ErrorAlert, Notice, ReasonModal, StatusBadge, notify } from '../../ui'
import FormPanel from '../byproducts/FormPanel'
import { newIdempotencyKey, useSubmissionKeys } from '../credits/creditsApi'
import { PAGE_SIZE, REASON_KINDS, REASON_MIN, WATER, WATER_KINDS, downloadFile, errorText, m3Text, parseM3, warningsText, writeBody } from './pomaceApi'

const AGE_TONES = { ok: 'success', warning: 'warning', over: 'danger' }
// the warning and the limit passed apart by their shape too, not by the colour alone
const AGE_ICONS = { warning: IconAlertTriangle, over: IconCircleX }
const EER = /^\d{6}\*?$/

// The vegetation water in m³ (3 decimals): the containers with stock, volume and the age of the
// oldest water (L. 574/1996 art. 6: the storage limit and the notice to the mayor), and the
// movements: the estimate of each milling and its measure, the exits as waste with their FIR, the
// losses and the opening balance with a reason, the transfers, the reversals (stock.adjust; the
// measure of a milling also byproducts.pomace, until the milling is confirmed at the SIAN). The
// physical stock never goes below zero (409 `stock_negative` with the day). Writes with
// byproducts.pomace; the `pomace.` and `spreading.` events reload.
export default function VegetationWaterTab({ user }) {
  const { t } = useTranslation()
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
      const [rows, list] = await Promise.all([apiFetch(WATER.containers), fetchPage(WATER.movements, { page: page + 1, pageSize: PAGE_SIZE })])
      setContainers(rows)
      setMovements(list.results)
      setCount(list.count)
      if (list.page !== page + 1) setPage(list.page - 1) // the page asked is gone: the first came
    } catch (err) {
      setError(errorText(err, 'pomace.water.load_failed'))
    }
  }, [page])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['pomace.', 'spreading.'], load), [load])

  const done = (message, warnings = []) => {
    setDialog(null)
    if (warnings.length) notify.warning(message, warningsText(warnings))
    else notify.success(message)
    load()
  }

  const reverse = async (reason) => {
    const movement = dialog.movement
    try {
      await submissions.send(`reverse:${movement.id}`, (idempotencyKey) => apiFetch(`${WATER.movements}${movement.id}/reverse/`, {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      // the milling was confirmed at the SIAN meanwhile: its row loses the reversal
      if (err instanceof ApiError && err.code === 'milling_sian_confirmed') load()
      throw errorText(err, 'pomace.reverse_failed')
    }
    done(t('pomace.reversed'))
  }

  const downloadFir = async (row) => {
    try {
      await downloadFile(`${WATER.movements}${row.id}/fir/`, `fir-acque-${row.id}`)
    } catch (err) {
      notify.error(errorText(err, 'pomace.download_failed'))
    }
  }

  if (error && !containers) {
    return (
      <ErrorAlert error={error} data-test-subj="vegwater-load-error">
        <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="vegwater-retry">
          {t('pomace.retry')}
        </Button>
      </ErrorAlert>
    )
  }
  if (!containers) {
    return <Stack gap="xs" data-test-subj="vegwater-loading">{[0, 1, 2, 3, 4, 5].map((row) => <Skeleton key={row} height={14} radius="sm" />)}</Stack>
  }

  const over = containers.filter((row) => row.age_state === 'over')
  const containerColumns = [
    {
      field: 'code', name: t('pomace.water.code'),
      render: (code, row) => (
        <Group gap={6} wrap="wrap">
          <span>{code}</span>
          {row.is_default && <StatusBadge>{t('pomace.water.default')}</StatusBadge>}
          {/* L. 574/1996 art. 6: the storage is notified to the mayor beforehand */}
          {row.storage_notice_missing && (
            <StatusBadge tone="warning" data-test-subj={`vegwater-storage-notice-missing-${code}`}>{t('pomace.water.storage_notice_missing')}</StatusBadge>
          )}
        </Group>
      ),
    },
    { field: 'name', name: t('pomace.water.name') },
    { field: 'stock_m3', name: t('pomace.water.stock'), align: 'right', render: (value, row) => <span data-test-subj={`vegwater-stock-${row.code}`}>{m3Text(value)}</span> },
    { field: 'volume_m3', name: t('pomace.water.volume'), align: 'right', render: (value) => m3Text(value) },
    {
      field: 'age_days', name: t('pomace.water.age'),
      render: (age, row) => {
        if (age === null) return '—'
        // the state is the server's (the policy's warning days, the storage limit), read out too
        const AgeIcon = AGE_ICONS[row.age_state]
        return (
          <StatusBadge tone={AGE_TONES[row.age_state]} leftSection={AgeIcon ? <AgeIcon size={12} aria-hidden /> : null}
            data-test-subj={`vegwater-age-${row.code}`} data-state={row.age_state}>
            {AgeIcon && <VisuallyHidden>{`${t(`pomace.water.age_state_${row.age_state}`)} `}</VisuallyHidden>}
            {t('pomace.water.age_days', { count: age, since: formatDate(row.oldest_on) })}
          </StatusBadge>
        )
      },
    },
    { field: 'is_active', name: t('pomace.water.active'), render: (value) => (value ? t('pomace.yes') : t('pomace.no')) },
  ]
  const containerActions = canWrite ? [{
    name: t('pomace.water.edit'),
    render: (row) => (
      <OnlineOnly showReason={false}>
        <Button size="xs" variant="subtle" onClick={() => setDialog({ name: 'container', container: row })} data-test-subj={`vegwater-container-edit-${row.code}`}>
          {t('pomace.water.edit')}
        </Button>
      </OnlineOnly>
    ),
  }] : undefined
  const columns = [
    { field: 'occurred_at', name: t('pomace.columns.date'), render: (value) => formatDateTime(value) },
    { field: 'container', name: t('pomace.water.container'), render: (container) => container.code },
    { field: 'kind', name: t('pomace.columns.kind'), render: (kind, row) => (
      <span data-test-subj={`vegwater-kind-${row.id}`}>{t(`pomace.water.kinds.${kind}`)}{kind === 'production' ? ` · ${row.measured ? t('pomace.water.measured') : t('pomace.water.estimated')}` : ''}</span>
    ) },
    { field: 'signed_m3', name: t('pomace.water.m3'), align: 'right', render: (value, row) => <span data-test-subj={`vegwater-m3-${row.id}`}>{m3Text(value)}</span> },
    {
      name: t('pomace.columns.document'),
      render: (row) => {
        if (!row.fir_number) return row.ticket ? t('pomace.partita', { number: row.ticket.queue_number }) : (row.reason || '—')
        return (
          <Group gap={4} wrap="nowrap">
            <span>{t('pomace.fir_label', { number: row.fir_number, eer: row.eer_code })}</span>
            {row.has_fir && (
              <Tooltip label={t('pomace.download_fir')}>
                <ActionIcon size="sm" variant="subtle" aria-label={t('pomace.download_fir')} onClick={() => downloadFir(row)} data-test-subj={`vegwater-fir-download-${row.id}`}>
                  <IconDownload size={16} />
                </ActionIcon>
              </Tooltip>
            )}
          </Group>
        )
      },
    },
  ]
  const actions = [
    {
      name: t('pomace.water.measure'),
      available: (row) => canWrite && row.kind === 'production' && !row.measured && !row.reversed_by_id && Boolean(row.milling_batch_id),
      render: (row) => (
        <OnlineOnly showReason={false}>
          <Button size="xs" variant="subtle" onClick={() => setDialog({ name: 'movement', measure: row })} data-test-subj={`vegwater-measure-${row.id}`}>
            {t('pomace.water.measure')}
          </Button>
        </OnlineOnly>
      ),
    },
    {
      name: t('pomace.reverse'),
      available: (row) => row.reversible && (canAdjust || (canWrite && row.kind === 'production' && row.measured && !row.milling_sian_confirmed)),
      render: (row) => (
        <OnlineOnly showReason={false}>
          <Button size="xs" variant="subtle" color="red" onClick={() => setDialog({ name: 'reverse', movement: row })} data-test-subj={`vegwater-reverse-${row.id}`}>
            {t('pomace.reverse')}
          </Button>
        </OnlineOnly>
      ),
    },
    {
      name: t('pomace.reversed_label'),
      available: (row) => Boolean(row.reversed_by_id),
      render: () => <Text size="xs" c="dimmed">{t('pomace.reversed_label')}</Text>,
    },
  ]
  const pages = Math.ceil(count / PAGE_SIZE)

  return (
    <Stack gap="lg" data-test-subj="vegwater-tab">
      {over.length > 0 && (
        <Notice title={t('pomace.water.over_title')} data-test-subj="vegwater-over-callout">
          {t('pomace.water.over_help', { codes: over.map((row) => row.code).join(', '), days: over[0].storage_max_days })}
        </Notice>
      )}
      <Stack gap="sm">
        <Group justify="space-between" align="center" wrap="wrap">
          <Title order={3} size="h4">{t('pomace.water.containers')}</Title>
          {canWrite && (
            <Group gap="sm" wrap="wrap">
              <OnlineOnly showReason={false}>
                <Button variant="default" onClick={() => setDialog({ name: 'container' })} data-test-subj="vegwater-container-new">{t('pomace.water.new_container')}</Button>
              </OnlineOnly>
              <OnlineOnly showReason={false}>
                <Button variant="default" onClick={() => setDialog({ name: 'transfer' })} disabled={containers.length < 2} data-test-subj="vegwater-transfer-new">
                  {t('pomace.water.new_transfer')}
                </Button>
              </OnlineOnly>
              <OnlineOnly showReason={false}>
                <Button variant="filled" onClick={() => setDialog({ name: 'movement' })} disabled={!containers.length} data-test-subj="vegwater-movement-new">
                  {t('pomace.water.new_movement')}
                </Button>
              </OnlineOnly>
            </Group>
          )}
        </Group>
        <Box data-test-subj="vegwater-containers">
          <DataTable
            items={containers}
            columns={containerColumns}
            actions={containerActions}
            searchable={false}
            stickyHeader={false}
            caption={t('pomace.water.containers')}
            noItemsMessage={t('pomace.water.no_containers')}
            rowProps={(row) => ({ 'data-test-subj': `vegwater-container-${row.code}` })}
          />
        </Box>
        {containers.length > 0 && (
          <Text size="xs" c="dimmed" data-test-subj="vegwater-age-help">
            {t('pomace.water.age_help', { warning: containers[0].warning_days, max: containers[0].storage_max_days })}
          </Text>
        )}
      </Stack>
      <Stack gap="sm">
        <Title order={3} size="h4">{t('pomace.water.movements')}</Title>
        <Box data-test-subj="vegwater-movements">
          <DataTable
            items={movements}
            columns={columns}
            actions={actions}
            searchable={false}
            stickyHeader={false}
            caption={t('pomace.water.movements')}
            noItemsMessage={t('pomace.no_movements')}
            rowProps={(row) => ({ 'data-test-subj': `vegwater-movement-row-${row.id}` })}
          />
        </Box>
        {pages > 1 && (
          <Group justify="flex-end">
            <Pagination total={pages} value={page + 1} onChange={(next) => setPage(next - 1)} data-test-subj="vegwater-movements-pages" />
          </Group>
        )}
      </Stack>
      {dialog?.name === 'container' && (
        <ContainerModal container={dialog.container} onClose={() => setDialog(null)} onSaved={() => done(t('pomace.water.container_saved'))} />
      )}
      {dialog?.name === 'movement' && (
        <WaterMovementModal containers={containers} measure={dialog.measure} canAdjust={canAdjust} onClose={() => setDialog(null)}
          onSaved={(movement) => done(t('pomace.water.movement_saved'), movement.warnings)} />
      )}
      {dialog?.name === 'transfer' && (
        <TransferModal containers={containers} onClose={() => setDialog(null)} onSaved={(result) => done(t('pomace.water.transfer_saved'), result.warnings)} />
      )}
      {dialog?.name === 'reverse' && (
        <ReasonModal title={t('pomace.reverse_title')} description={t('pomace.water.reverse_help')} label={t('pomace.reason')} minLength={REASON_MIN}
          confirmLabel={t('pomace.reverse')} testSubj="vegwater-reverse" onConfirm={reverse} onClose={() => setDialog(null)} />
      )}
    </Stack>
  )
}

function useSave(onSaved) {
  const keyRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (path, method, body, fallbackKey) => {
    if (busy) return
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

const containerOptions = (containers) => containers.map((row) => ({ value: String(row.id), label: `${row.code} · ${m3Text(row.stock_m3)}` }))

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
    <TextInput label={label} value={form[field]} onChange={(event) => set(field)(event.currentTarget.value)} data-test-subj={`vegwater-container-${field}`} {...extra} />
  )
  return (
    <FormPanel title={container ? t('pomace.water.edit_container', { code: container.code }) : t('pomace.water.new_container')} testSubj="vegwater-container"
      busy={busy} error={error} disabled={invalid} saveLabel={t('pomace.save')} onSave={submit} onClose={onClose}>
      <Stack gap="sm">
        {text('code', t('pomace.water.code'), { maxLength: 16, required: true })}
        {text('name', t('pomace.water.name'), { maxLength: 80, required: true })}
        <DecimalInput label={t('pomace.water.volume')} required unit="m³" value={form.volume_m3} onChange={set('volume_m3')} data-test-subj="vegwater-container-volume_m3" />
        {text('comune_code', t('pomace.water.comune'), { maxLength: 6, inputMode: 'numeric' })}
        {text('location', t('pomace.water.location'), { maxLength: 200 })}
        {text('storage_notice_ref', t('pomace.water.storage_notice'), { maxLength: 60 })}
        <DateField label={t('pomace.water.storage_notice_date')} value={form.storage_notice_date} onChange={set('storage_notice_date')}
          data-test-subj="vegwater-container-storage_notice_date" />
        <Checkbox label={t('pomace.water.is_default')} checked={form.is_default} onChange={(event) => set('is_default')(event.currentTarget.checked)}
          data-test-subj="vegwater-container-is_default" />
        <Checkbox label={t('pomace.water.active')} checked={form.is_active} onChange={(event) => set('is_active')(event.currentTarget.checked)}
          data-test-subj="vegwater-container-is_active" />
      </Stack>
    </FormPanel>
  )
}

// the opening balance is stock.adjust's, as the pomace's
function WaterMovementModal({ containers, measure, canAdjust = false, onClose, onSaved }) {
  const { t } = useTranslation()
  const kinds = WATER_KINDS.filter((value) => canAdjust || value !== 'opening_balance')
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
  const [millings, setMillings] = useState(null)
  const [millingsError, setMillingsError] = useState('')
  const [millingId, setMillingId] = useState('')
  const { busy, error, save, reset } = useSave(onSaved)
  const amount = parseM3(m3)
  const waste = kind === 'waste_exit'
  const needsReason = REASON_KINDS.includes(kind)
  // the measure of a milling chosen here, one without an estimate too (else from its estimate's row)
  const millingMeasure = !measure && kind === 'production'
  const invalid = !amount || !containerId || (needsReason && reason.trim().length < REASON_MIN)
    || (waste && (!EER.test(eer.trim()) || !firNumber.trim() || !firFile)) || (millingMeasure && !millingId)
  const changed = (setter) => (value) => { reset(); setter(value) }

  // the latest completed millings without their vegetation water (?without_water_production), read
  // when the measure of one is asked
  useEffect(() => {
    if (!millingMeasure || millings) return undefined
    let alive = true
    apiFetch(`${WATER.millings}?without_water_production=1&page_size=50`)
      .then((data) => { if (alive) setMillings(data.results ?? []) })
      .catch((err) => { if (alive) setMillingsError(errorText(err, 'pomace.water.millings_failed')) })
    return () => { alive = false }
  }, [millingMeasure, millings])
  const submit = () => {
    const fields = {
      // a measure is of its milling: the server dates it the completion
      container_id: Number(containerId), kind, m3: amount, ...(!measure && !millingMeasure && day !== millToday() ? { occurred_at: day } : {}),
      ...(reason.trim() ? { reason: reason.trim() } : {}), ...(measure ? { milling_batch_id: measure.milling_batch_id } : {}),
      ...(millingMeasure ? { milling_batch_id: Number(millingId) } : {}),
      ...(waste ? { eer_code: eer.trim(), fir_number: firNumber.trim(), ...(counterparty ? { counterparty_id: Number(counterparty) } : {}),
        ...(carrier.trim() ? { carrier_text: carrier.trim() } : {}), ...(transport.trim() ? { transport_document: transport.trim() } : {}) } : {}),
    }
    return save(WATER.movements, 'POST', writeBody(fields, waste ? { fir_file: firFile } : {}), 'pomace.water.movement_failed')
  }
  return (
    <FormPanel title={measure ? t('pomace.water.measure_title', { m3: m3Text(measure.m3) }) : t('pomace.water.new_movement')} testSubj="vegwater-movement"
      busy={busy} error={error} disabled={invalid} saveLabel={t('pomace.save')} onSave={submit} onClose={onClose}>
      <Stack gap="sm">
        <NativeSelect label={t('pomace.water.container')} value={containerId} disabled={Boolean(measure)} onChange={(event) => changed(setContainerId)(event.currentTarget.value)}
          data={containerOptions(containers)} data-test-subj="vegwater-movement-container" />
        {!measure && (
          <NativeSelect label={t('pomace.columns.kind')} value={kind} onChange={(event) => changed(setKind)(event.currentTarget.value)}
            data={kinds.map((value) => ({ value, label: t(value === 'production' ? 'pomace.water.milling_measure' : `pomace.water.kinds.${value}`) }))}
            data-test-subj="vegwater-movement-kind" />
        )}
        {millingMeasure && (
          <NativeSelect label={t('pomace.water.milling')} required description={t('pomace.water.milling_help')} value={millingId}
            error={millingsError || undefined} onChange={(event) => changed(setMillingId)(event.currentTarget.value)}
            data={[{ value: '', label: '' }, ...(millings ?? []).map((row) => ({ value: String(row.batch_id),
              label: `${t('pomace.partita', { number: row.queue_number })} · ${formatDateTime(row.completed_at)}${row.customer_number ? ` · ${row.customer_number}` : ''}` }))]}
            data-test-subj="vegwater-movement-milling" />
        )}
        <DecimalInput label={t('pomace.water.m3')} required unit="m³" value={m3} error={m3 !== '' && !amount} onChange={changed(setM3)} data-test-subj="vegwater-movement-m3" />
        {millingMeasure ? null : measure ? (
          <Text size="xs" c="dimmed" data-test-subj="vegwater-movement-measure-date">{t('pomace.water.measure_date', { when: formatDateTime(measure.occurred_at) })}</Text>
        ) : (
          <DateField label={t('pomace.exit.date')} description={t('pomace.water.date_help')} value={day} max={millToday()} onChange={changed(setDay)}
            data-test-subj="vegwater-movement-date" />
        )}
        {waste && (
          <>
            <Notice title={t('pomace.exit.waste_title')}>{t('pomace.water.waste_help')}</Notice>
            <TextInput label={t('pomace.exit.eer')} required maxLength={7} value={eer} onChange={(event) => changed(setEer)(event.currentTarget.value)}
              data-test-subj="vegwater-movement-eer" />
            <TextInput label={t('pomace.exit.fir_number')} required maxLength={40} value={firNumber} onChange={(event) => changed(setFirNumber)(event.currentTarget.value)}
              data-test-subj="vegwater-movement-fir-number" />
            <FileInput label={t('pomace.exit.fir_file')} required placeholder={t('pomace.choose_file')} accept="application/pdf,image/png,image/jpeg,application/xml"
              clearable value={firFile} onChange={(file) => changed(setFirFile)(file ?? null)} fileInputProps={{ 'data-test-subj': 'vegwater-movement-fir-file' }} />
            <CustomerPicker label={t('pomace.exit.counterparty')} description={t('pomace.optional')} value={counterparty}
              onChange={(value) => changed(setCounterparty)(value ? String(value) : '')} wrapperProps={{ 'data-test-subj': 'vegwater-movement-counterparty' }} />
            <TextInput label={t('pomace.exit.carrier')} description={t('pomace.optional')} maxLength={200} value={carrier}
              onChange={(event) => changed(setCarrier)(event.currentTarget.value)} data-test-subj="vegwater-movement-carrier" />
            <TextInput label={t('pomace.water.transport_document')} description={t('pomace.optional')} maxLength={60} value={transport}
              onChange={(event) => changed(setTransport)(event.currentTarget.value)} data-test-subj="vegwater-movement-transport" />
          </>
        )}
        <TextInput label={t('pomace.reason')} required={needsReason} maxLength={200} value={reason}
          description={`${needsReason ? t('pomace.reason_min', { min: REASON_MIN }) : t('pomace.optional')} ${t('credits.no_personal_data')}`}
          onChange={(event) => changed(setReason)(event.currentTarget.value)} data-test-subj="vegwater-movement-reason" />
      </Stack>
    </FormPanel>
  )
}

function TransferModal({ containers, onClose, onSaved }) {
  const { t } = useTranslation()
  const [from, setFrom] = useState(String(containers[0]?.id ?? ''))
  const [to, setTo] = useState(String(containers[1]?.id ?? ''))
  const [m3, setM3] = useState('')
  const { busy, error, save, reset } = useSave(onSaved)
  const amount = parseM3(m3)
  const options = containerOptions(containers)
  return (
    <FormPanel title={t('pomace.water.new_transfer')} testSubj="vegwater-transfer" busy={busy} error={error} disabled={!amount || from === to}
      saveLabel={t('pomace.save')} onClose={onClose}
      onSave={() => save(WATER.transfers, 'POST', { from_container_id: Number(from), to_container_id: Number(to), m3: amount }, 'pomace.water.transfer_failed')}>
      <Stack gap="sm">
        <NativeSelect label={t('pomace.water.from')} value={from} onChange={(event) => { reset(); setFrom(event.currentTarget.value) }} data={options}
          data-test-subj="vegwater-transfer-from" />
        <NativeSelect label={t('pomace.water.to')} value={to} onChange={(event) => { reset(); setTo(event.currentTarget.value) }} data={options}
          data-test-subj="vegwater-transfer-to" />
        <DecimalInput label={t('pomace.water.m3')} required unit="m³" value={m3} error={m3 !== '' && !amount} onChange={(value) => { reset(); setM3(value) }}
          data-test-subj="vegwater-transfer-m3" />
      </Stack>
    </FormPanel>
  )
}
