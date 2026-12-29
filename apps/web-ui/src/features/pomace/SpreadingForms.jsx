import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Button, Checkbox, FileInput, Group, NativeSelect, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconPlus, IconTrash } from '@tabler/icons-react'
import { ApiError, apiFetch } from '../../lib/api'
import { formatDate, formatDateTime, formatKg, millToday } from '../../lib/format'
import { CustomerPicker, DateField, DecimalInput, Notice } from '../../ui'
import FormPanel from '../byproducts/FormPanel'
import { newIdempotencyKey } from '../credits/creditsApi'
import {
  DECLARATIONS, EXCLUSIONS, MATERIALS, POMACE, PROFESSIONALS, REPORT_MISSING, SPREADING, SPREADING_EXIT_DESTINATIONS, TENURES, cadastre, errorText,
  m3Text, parseHa, parseM3, writeBody,
} from './pomaceApi'

// The forms of the spreading tab: a plot (cadastre, hectares, holder, the exclusions of L. 574/1996
// art. 5 with the day of their check), a notice to the mayor (one comune, the period, the plots
// with the planned m³), its sending (without the technical report a confirmation sent as
// `acknowledge`), its technical report, a spreading (with the two declarations of the day) and a
// mayor's ordinance. Each submits once (an Idempotency-Key kept for a retry of the same body) and
// closes only after the server answered.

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

const materialOptions = (t) => MATERIALS.map((value) => ({ value, label: t(`pomace.spreading.materials.${value}`) }))

export function ParcelFlyout({ parcel, onClose, onSaved }) {
  const { t } = useTranslation()
  const [form, setForm] = useState({
    comune_code: parcel?.comune_code ?? '', section: parcel?.section ?? '', sheet: parcel?.sheet ?? '', parcel: parcel?.parcel ?? '',
    area_ha: parcel?.area_ha ?? '', utilized_area_ha: parcel?.utilized_area_ha ?? '', holder_id: parcel?.holder?.id ?? '',
    holder_text: parcel?.holder_text ?? '', tenure: parcel?.tenure ?? '', exclusions_checked_on: parcel?.exclusions_checked_on ?? millToday(),
    is_active: parcel?.is_active ?? true, notes: parcel?.notes ?? '',
    ...Object.fromEntries(EXCLUSIONS.map((field) => [field, parcel?.[field] ?? false])),
  })
  const { busy, error, save, reset } = useSave(onSaved)
  const set = (field) => (value) => { reset(); setForm((previous) => ({ ...previous, [field]: value })) }
  const area = parseHa(form.area_ha)
  const sau = form.utilized_area_ha === '' || form.utilized_area_ha === null ? null : parseHa(form.utilized_area_ha)
  const invalid = !/^\d{6}$/.test(form.comune_code) || !form.sheet.trim() || !form.parcel.trim() || !area
    || (form.utilized_area_ha !== '' && form.utilized_area_ha !== null && !sau)
  const submit = () => save(parcel ? `${SPREADING.parcels}${parcel.id}/` : SPREADING.parcels, parcel ? 'PATCH' : 'POST', {
    ...form, sheet: form.sheet.trim(), parcel: form.parcel.trim(), area_ha: area, utilized_area_ha: sau,
    holder_id: form.holder_id ? Number(form.holder_id) : null, exclusions_checked_on: form.exclusions_checked_on || null,
  }, 'pomace.spreading.parcel_failed')
  const text = (field, label, extra = {}) => (
    <TextInput label={label} value={form[field] ?? ''} onChange={(event) => set(field)(event.currentTarget.value)} data-test-subj={`spreading-parcel-${field}`} {...extra} />
  )
  return (
    <FormPanel title={parcel ? t('pomace.spreading.edit_parcel') : t('pomace.spreading.new_parcel')} testSubj="spreading-parcel"
      panelTestSubj="spreading-parcel-flyout" busy={busy} error={error} disabled={invalid} saveLabel={t('pomace.save')} onSave={submit} onClose={onClose}>
      <Stack gap="sm">
        <Text size="xs" c="dimmed">{t('pomace.spreading.privacy')}</Text>
        {text('comune_code', t('pomace.spreading.comune'), { maxLength: 6, inputMode: 'numeric', required: true })}
        <Group grow align="flex-start" gap="sm">
          {text('section', t('pomace.spreading.section'), { maxLength: 4 })}
          {text('sheet', t('pomace.spreading.sheet'), { maxLength: 10, required: true })}
          {text('parcel', t('pomace.spreading.parcel'), { maxLength: 20, required: true })}
        </Group>
        <Group grow align="flex-start" gap="sm">
          <DecimalInput label={t('pomace.spreading.area')} required unit="ha" value={form.area_ha} onChange={set('area_ha')} data-test-subj="spreading-parcel-area_ha" />
          <DecimalInput label={t('pomace.spreading.sau')} unit="ha" value={form.utilized_area_ha ?? ''} onChange={set('utilized_area_ha')}
            data-test-subj="spreading-parcel-utilized_area_ha" />
        </Group>
        <CustomerPicker label={t('pomace.spreading.holder')} description={t('pomace.optional')} value={form.holder_id}
          onChange={(value) => set('holder_id')(value ? String(value) : '')} wrapperProps={{ 'data-test-subj': 'spreading-parcel-holder' }} />
        {!form.holder_id && text('holder_text', t('pomace.spreading.holder_text'), { maxLength: 200 })}
        <NativeSelect label={t('pomace.spreading.tenure')} value={form.tenure} onChange={(event) => set('tenure')(event.currentTarget.value)}
          data={TENURES.map((value) => ({ value, label: t(`pomace.spreading.tenures.${value || 'none'}`) }))} data-test-subj="spreading-parcel-tenure" />
        <Title order={4}>{t('pomace.spreading.exclusions_title')}</Title>
        {EXCLUSIONS.map((field) => (
          <Checkbox key={field} label={t(`pomace.spreading.exclusion_fields.${field}`)} checked={Boolean(form[field])}
            onChange={(event) => set(field)(event.currentTarget.checked)} data-test-subj={`spreading-parcel-${field}`} />
        ))}
        <DateField label={t('pomace.spreading.checked_on')} value={form.exclusions_checked_on ?? ''} max={millToday()} onChange={set('exclusions_checked_on')}
          data-test-subj="spreading-parcel-exclusions_checked_on" />
        <Checkbox label={t('pomace.water.active')} checked={form.is_active} onChange={(event) => set('is_active')(event.currentTarget.checked)}
          data-test-subj="spreading-parcel-is_active" />
      </Stack>
    </FormPanel>
  )
}

const emptyPlot = () => ({ parcel_id: '', material: 'vegetation_water', planned_m3: '' })

export function NoticeFlyout({ notice, parcels, leadDays, onClose, onSaved }) {
  const { t } = useTranslation()
  const [form, setForm] = useState({
    comune_code: notice?.comune_code ?? parcels[0]?.comune_code ?? '', recipient: notice?.recipient ?? '',
    period_from: notice?.period_from ?? '', period_to: notice?.period_to ?? '', form: notice?.form ?? '', notes: notice?.notes ?? '',
  })
  const [plots, setPlots] = useState(notice?.plots?.map((plot) => ({ parcel_id: String(plot.parcel_id), material: plot.material,
    planned_m3: plot.planned_m3 })) ?? [emptyPlot()])
  const { busy, error, save, reset } = useSave(onSaved)
  const set = (field) => (value) => { reset(); setForm((previous) => ({ ...previous, [field]: value })) }
  const setPlot = (index, field) => (value) => { reset(); setPlots((previous) => previous.map((plot, at) => (at === index ? { ...plot, [field]: value } : plot))) }
  const comunes = [...new Set(parcels.map((row) => row.comune_code))]
  const ofComune = parcels.filter((row) => row.comune_code === form.comune_code)
  const parsed = plots.map((plot) => ({ ...plot, planned: parseM3(plot.planned_m3) }))
  const invalid = !form.comune_code || !form.recipient.trim() || !form.period_from || !form.period_to || form.period_to < form.period_from
    || !parsed.length || parsed.some((plot) => !plot.parcel_id || !plot.planned)
  const submit = () => save(notice ? `${SPREADING.notices}${notice.id}/` : SPREADING.notices, notice ? 'PATCH' : 'POST', {
    comune_code: form.comune_code, recipient: form.recipient.trim(), period_from: form.period_from, period_to: form.period_to,
    ...(form.form ? { form: form.form } : {}), notes: form.notes.trim(),
    plots: parsed.map((plot) => ({ parcel_id: Number(plot.parcel_id), material: plot.material, planned_m3: plot.planned })),
  }, 'pomace.spreading.notice_failed')
  const parcelOptions = [{ value: '', label: '' }, ...ofComune.map((row) => ({ value: String(row.id), label: `${cadastre(row)} · ${row.area_ha} ha` }))]
  return (
    <FormPanel title={notice ? t('pomace.spreading.edit_notice') : t('pomace.spreading.new_notice')} size="md" testSubj="spreading-notice"
      panelTestSubj="spreading-notice-flyout" busy={busy} error={error} disabled={invalid} saveLabel={t('pomace.save')} onSave={submit} onClose={onClose}>
      <Stack gap="sm">
        <Text size="xs" c="dimmed">{t('pomace.spreading.notice_help', { days: t('pomace.spreading.days', { count: leadDays }) })}</Text>
        <NativeSelect label={t('pomace.spreading.comune')} required value={form.comune_code}
          onChange={(event) => { set('comune_code')(event.currentTarget.value); setPlots([emptyPlot()]) }}
          data={comunes.map((value) => ({ value, label: value }))} data-test-subj="spreading-notice-comune" />
        <TextInput label={t('pomace.spreading.recipient')} required maxLength={200} value={form.recipient}
          onChange={(event) => set('recipient')(event.currentTarget.value)} data-test-subj="spreading-notice-recipient" />
        <Group grow align="flex-start" gap="sm">
          <DateField label={t('pomace.spreading.period_from')} required value={form.period_from} onChange={set('period_from')} data-test-subj="spreading-notice-from" />
          <DateField label={t('pomace.spreading.period_to')} required value={form.period_to} onChange={set('period_to')} data-test-subj="spreading-notice-to" />
          <NativeSelect label={t('pomace.spreading.form')} value={form.form} onChange={(event) => set('form')(event.currentTarget.value)}
            data={['', 'AV1', 'AVS'].map((value) => ({ value, label: value || t('pomace.spreading.form_auto') }))} data-test-subj="spreading-notice-form" />
        </Group>
        <Title order={4}>{t('pomace.spreading.plots')}</Title>
        {plots.map((plot, index) => (
          // a plot has no id of its own until saved: its place in the list is its key
          <Group key={index} gap="sm" align="flex-end" wrap="nowrap">
            <NativeSelect flex={2} label={t('pomace.spreading.parcel_label')} required value={plot.parcel_id} data={parcelOptions}
              onChange={(event) => setPlot(index, 'parcel_id')(event.currentTarget.value)} data-test-subj={`spreading-notice-plot-parcel-${index}`} />
            <NativeSelect flex={2} label={t('pomace.spreading.material')} value={plot.material} data={materialOptions(t)}
              onChange={(event) => setPlot(index, 'material')(event.currentTarget.value)} data-test-subj={`spreading-notice-plot-material-${index}`} />
            <DecimalInput flex={1} label={t('pomace.spreading.planned')} required unit="m³" value={plot.planned_m3} onChange={setPlot(index, 'planned_m3')}
              data-test-subj={`spreading-notice-plot-m3-${index}`} />
            <ActionIcon variant="subtle" color="red" size="input-sm" aria-label={t('pomace.spreading.remove_plot')} disabled={plots.length === 1}
              onClick={() => { reset(); setPlots((previous) => previous.filter((_plot, at) => at !== index)) }} data-test-subj={`spreading-notice-plot-remove-${index}`}>
              <IconTrash size={16} />
            </ActionIcon>
          </Group>
        ))}
        <Group>
          <Button variant="subtle" leftSection={<IconPlus size={16} />} onClick={() => { reset(); setPlots((previous) => [...previous, emptyPlot()]) }}
            data-test-subj="spreading-notice-plot-add">
            {t('pomace.spreading.add_plot')}
          </Button>
        </Group>
        <TextInput label={t('pomace.inventory.notes')} description={t('pomace.optional')} maxLength={1000} value={form.notes}
          onChange={(event) => set('notes')(event.currentTarget.value)} data-test-subj="spreading-notice-notes" />
      </Stack>
    </FormPanel>
  )
}

export function SendModal({ notice, onClose, onSaved }) {
  const { t } = useTranslation()
  const [sentOn, setSentOn] = useState(millToday())
  const [protocol, setProtocol] = useState('')
  const [protocolDate, setProtocolDate] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const { busy, error, save, reset } = useSave(onSaved)
  const reportMissing = !notice.has_report
  return (
    <FormPanel title={t('pomace.spreading.send_title')} testSubj="spreading-send" busy={busy} error={error} disabled={!sentOn || (reportMissing && !confirmed)}
      onClose={onClose} saveLabel={t('pomace.spreading.send')}
      onSave={() => save(`${SPREADING.notices}${notice.id}/send/`, 'POST', {
        sent_on: sentOn, protocol_number: protocol.trim(), protocol_date: protocolDate || null,
        ...(reportMissing && confirmed ? { acknowledge: [REPORT_MISSING] } : {}),
      }, 'pomace.spreading.send_failed')}>
      <Stack gap="sm">
        <Text size="sm">{t('pomace.spreading.send_help')}</Text>
        {reportMissing && (
          <Notice title={t('pomace.spreading.report_missing_title')} data-test-subj="spreading-send-report-missing">
            <Stack gap="xs">
              <Text size="sm">{t('pomace.spreading.report_missing_help')}</Text>
              <Checkbox label={t('pomace.spreading.report_missing_confirm')} checked={confirmed}
                onChange={(event) => { reset(); setConfirmed(event.currentTarget.checked) }} data-test-subj="spreading-send-confirm-report" />
            </Stack>
          </Notice>
        )}
        <DateField label={t('pomace.spreading.sent_on')} required value={sentOn} max={millToday()} onChange={(value) => { reset(); setSentOn(value) }}
          data-test-subj="spreading-send-date" />
        <TextInput label={t('pomace.spreading.protocol')} description={t('pomace.optional')} maxLength={40} value={protocol}
          onChange={(event) => { reset(); setProtocol(event.currentTarget.value) }} data-test-subj="spreading-send-protocol" />
        <DateField label={t('pomace.spreading.protocol_date')} description={t('pomace.optional')} value={protocolDate}
          onChange={(value) => { reset(); setProtocolDate(value) }} data-test-subj="spreading-send-protocol-date" />
      </Stack>
    </FormPanel>
  )
}

export function ReportModal({ notice, onClose, onSaved }) {
  const { t } = useTranslation()
  const [file, setFile] = useState(null)
  const [kind, setKind] = useState(notice.professional_kind || '')
  const [registration, setRegistration] = useState(notice.professional_registration || '')
  const [day, setDay] = useState(notice.report_date || '')
  const { busy, error, save, reset } = useSave(onSaved)
  return (
    <FormPanel title={t('pomace.spreading.report_title')} testSubj="spreading-report" busy={busy} error={error} disabled={!file} saveLabel={t('pomace.save')}
      onClose={onClose}
      onSave={() => save(`${SPREADING.notices}${notice.id}/report/`, 'POST', writeBody({ professional_kind: kind, professional_registration: registration.trim(),
        report_date: day }, { report_file: file }), 'pomace.spreading.report_failed')}>
      <Stack gap="sm">
        <Text size="sm">{t('pomace.spreading.report_help')}</Text>
        <FileInput label={t('pomace.spreading.report_file')} required placeholder={t('pomace.choose_file')} accept="application/pdf,application/pkcs7-mime"
          clearable value={file} onChange={(next) => { reset(); setFile(next ?? null) }} fileInputProps={{ 'data-test-subj': 'spreading-report-file' }} />
        <NativeSelect label={t('pomace.spreading.professional')} value={kind} onChange={(event) => { reset(); setKind(event.currentTarget.value) }}
          data={PROFESSIONALS.map((value) => ({ value, label: t(`pomace.spreading.professionals.${value || 'none'}`) }))} data-test-subj="spreading-report-kind" />
        <TextInput label={t('pomace.spreading.registration')} maxLength={80} value={registration}
          onChange={(event) => { reset(); setRegistration(event.currentTarget.value) }} data-test-subj="spreading-report-registration" />
        <DateField label={t('pomace.spreading.report_date')} value={day} max={millToday()} onChange={(value) => { reset(); setDay(value) }}
          data-test-subj="spreading-report-date" />
      </Stack>
    </FormPanel>
  )
}

export function EventModal({ parcels, notices, containers, onClose, onSaved }) {
  const { t } = useTranslation()
  const [parcelId, setParcelId] = useState(String(parcels[0]?.id ?? ''))
  const [material, setMaterial] = useState('vegetation_water')
  const [m3, setM3] = useState('')
  const [day, setDay] = useState(millToday())
  const [noticeId, setNoticeId] = useState('')
  const [containerId, setContainerId] = useState(String(containers.find((row) => row.is_default)?.id ?? ''))
  const [transport, setTransport] = useState('')
  const [plate, setPlate] = useState('')
  const [performer, setPerformer] = useState('')
  const [pomaceExits, setPomaceExits] = useState(null)
  const [pomaceExitsError, setPomaceExitsError] = useState('')
  const [pomaceExitId, setPomaceExitId] = useState('')
  // the conditions of the day (art. 5 c, e): never ticked in advance, asked again for each spreading
  const [declared, setDeclared] = useState(() => Object.fromEntries(DECLARATIONS.map((field) => [field, false])))
  const { busy, error, save, reset } = useSave(onSaved)
  const amount = parseM3(m3)
  const water = material === 'vegetation_water'
  // the sent notices of the plot and material whose spreading year holds the day
  const covering = notices.filter((notice) => notice.plots.some((plot) => String(plot.parcel_id) === parcelId && plot.material === material)
    && (!notice.year_from || (notice.year_from <= day && day <= notice.year_to)))
  const chosenNotice = covering.some((notice) => String(notice.id) === noticeId) ? noticeId : ''
  const changed = (setter) => (value) => { reset(); setter(value) }
  const allDeclared = DECLARATIONS.every((field) => declared[field])
  const declare = (field) => (event) => {
    const { checked } = event.currentTarget
    reset()
    setDeclared((previous) => ({ ...previous, [field]: checked }))
  }
  // wet pomace: the exits of the pomace register to its own plots or to a third party's, not
  // reversed and in no other spreading, read when the material is chosen
  useEffect(() => {
    if (water || pomaceExits) return undefined
    let alive = true
    apiFetch(`${POMACE.movements}?kind=exit&page_size=100`)
      .then((data) => {
        if (!alive) return
        setPomaceExits((data.results ?? []).filter((row) => SPREADING_EXIT_DESTINATIONS.includes(row.destination) && !row.reversed_by_id && !row.spreading_event_id))
      })
      .catch((err) => { if (alive) setPomaceExitsError(errorText(err, 'pomace.spreading.pomace_exits_failed')) })
    return () => { alive = false }
  }, [water, pomaceExits])
  const submit = () => save(SPREADING.events, 'POST', {
    parcel_id: Number(parcelId), material, m3: amount, spread_on: day, ...(chosenNotice ? { notice_id: Number(chosenNotice) } : {}),
    ...(water && containerId ? { container_id: Number(containerId) } : {}),
    ...(!water && pomaceExitId ? { pomace_movement_id: Number(pomaceExitId) } : {}), transport_document: transport.trim(), vehicle_plate: plate.trim(),
    performed_by_text: performer.trim(), ...declared,
  }, 'pomace.spreading.event_failed')
  return (
    <FormPanel title={t('pomace.spreading.new_event')} testSubj="spreading-event" busy={busy} error={error} disabled={!amount || !parcelId || !allDeclared}
      saveLabel={t('pomace.save')} onSave={submit} onClose={onClose}>
      <Stack gap="sm">
        <NativeSelect label={t('pomace.spreading.parcel_label')} value={parcelId} onChange={(event) => changed(setParcelId)(event.currentTarget.value)}
          data={parcels.map((row) => ({ value: String(row.id), label: `${row.comune_code} · ${cadastre(row)}${row.is_excluded ? ` (${t('pomace.spreading.excluded_short')})` : ''}` }))}
          data-test-subj="spreading-event-parcel" />
        <NativeSelect label={t('pomace.spreading.material')} value={material} onChange={(event) => changed(setMaterial)(event.currentTarget.value)}
          data={materialOptions(t)} data-test-subj="spreading-event-material" />
        <Group grow align="flex-start" gap="sm">
          <DecimalInput label={t('pomace.water.m3')} required unit="m³" value={m3} error={m3 !== '' && !amount} onChange={changed(setM3)} data-test-subj="spreading-event-m3" />
          <DateField label={t('pomace.columns.date')} value={day} max={millToday()} onChange={changed(setDay)} data-test-subj="spreading-event-date" />
        </Group>
        <NativeSelect label={t('pomace.spreading.notice')} description={t('pomace.spreading.notice_auto')} value={chosenNotice}
          onChange={(event) => changed(setNoticeId)(event.currentTarget.value)}
          data={[{ value: '', label: t('pomace.spreading.notice_any') },
            ...covering.map((notice) => ({ value: String(notice.id), label: `#${notice.id} · ${formatDate(notice.sent_on)}${notice.protocol_number ? ` · ${notice.protocol_number}` : ''}` }))]}
          data-test-subj="spreading-event-notice" />
        {water && (
          <NativeSelect label={t('pomace.water.container')} description={t('pomace.spreading.container_help')} value={containerId}
            onChange={(event) => changed(setContainerId)(event.currentTarget.value)}
            data={[{ value: '', label: t('pomace.spreading.no_container') }, ...containers.map((row) => ({ value: String(row.id), label: `${row.code} · ${m3Text(row.stock_m3)}` }))]}
            data-test-subj="spreading-event-container" />
        )}
        {!water && (
          <NativeSelect label={t('pomace.spreading.pomace_exit')} description={t('pomace.spreading.pomace_exit_help')} value={pomaceExitId}
            error={pomaceExitsError || undefined} onChange={(event) => changed(setPomaceExitId)(event.currentTarget.value)}
            data={[{ value: '', label: t('pomace.spreading.pomace_exit_none') }, ...(pomaceExits ?? []).map((row) => ({ value: String(row.id),
              label: `${formatDateTime(row.occurred_at, { dateStyle: 'short' })} · ${formatKg(row.kg)} · ${t(`pomace.destinations.${row.destination}`)}` }))]}
            data-test-subj="spreading-event-pomace-exit" />
        )}
        <Group grow align="flex-start" gap="sm">
          <TextInput label={t('pomace.water.transport_document')} maxLength={60} value={transport} onChange={(event) => changed(setTransport)(event.currentTarget.value)}
            data-test-subj="spreading-event-transport" />
          <TextInput label={t('pomace.spreading.plate')} maxLength={16} value={plate} onChange={(event) => changed(setPlate)(event.currentTarget.value)}
            data-test-subj="spreading-event-plate" />
        </Group>
        <TextInput label={t('pomace.spreading.performer')} description={t('pomace.optional')} maxLength={120} value={performer}
          onChange={(event) => changed(setPerformer)(event.currentTarget.value)} data-test-subj="spreading-event-performer" />
        <Title order={4}>{t('pomace.spreading.declarations_title')}</Title>
        <Text size="xs" c="dimmed">{t('pomace.spreading.declarations_help')}</Text>
        {DECLARATIONS.map((field) => (
          <Checkbox key={field} label={t(`pomace.spreading.declarations.${field}`)} checked={declared[field]} onChange={declare(field)}
            data-test-subj={`spreading-event-${field}`} />
        ))}
      </Stack>
    </FormPanel>
  )
}

const LIMIT_FIELDS = Object.freeze({ vegetation_water: 'av_limit_m3_ha', wet_pomace: 'wet_pomace_limit_m3_ha' })

// A mayor's ordinance (L. 574/1996 art. 2 c. 2): it suspends the spreading in a comune or reduces
// the limit of a material, from a day (to a day, or until revoked).
export function OrdinanceModal({ comuni, onClose, onSaved }) {
  const { t } = useTranslation()
  const [form, setForm] = useState({
    comune_code: comuni[0] ?? '', reference: '', issued_on: millToday(), valid_from: millToday(), valid_to: '', suspended: false,
    av_limit_m3_ha: '', wet_pomace_limit_m3_ha: '', notes: '',
  })
  const { busy, error, save, reset } = useSave(onSaved)
  const set = (field) => (value) => { reset(); setForm((previous) => ({ ...previous, [field]: value })) }
  const limits = Object.fromEntries(Object.values(LIMIT_FIELDS).map((field) => [field, form[field] === '' ? null : parseM3(form[field])]))
  const badLimit = Object.values(LIMIT_FIELDS).some((field) => form[field] !== '' && !limits[field])
  const effect = form.suspended || Object.values(limits).some(Boolean)
  const invalid = !/^\d{6}$/.test(form.comune_code) || !form.reference.trim() || !form.issued_on || !form.valid_from
    || (form.valid_to && form.valid_to < form.valid_from) || badLimit || !effect
  const submit = () => save(SPREADING.ordinances, 'POST', {
    comune_code: form.comune_code, reference: form.reference.trim(), issued_on: form.issued_on, valid_from: form.valid_from,
    valid_to: form.valid_to || null, suspended: form.suspended, ...limits, notes: form.notes.trim(),
  }, 'pomace.spreading.ordinance_failed')
  return (
    <FormPanel title={t('pomace.spreading.new_ordinance')} testSubj="spreading-ordinance" busy={busy} error={error} disabled={invalid} saveLabel={t('pomace.save')}
      onSave={submit} onClose={onClose}>
      <Stack gap="sm">
        <Text size="sm">{t('pomace.spreading.ordinance_help')}</Text>
        <NativeSelect label={t('pomace.spreading.comune')} description={t('pomace.spreading.ordinance_comune_help')} value={form.comune_code}
          onChange={(event) => set('comune_code')(event.currentTarget.value)} data={comuni.map((value) => ({ value, label: value }))}
          data-test-subj="spreading-ordinance-comune_code" />
        <TextInput label={t('pomace.spreading.ordinance_reference')} required maxLength={60} value={form.reference}
          onChange={(event) => set('reference')(event.currentTarget.value)} data-test-subj="spreading-ordinance-reference" />
        <Group grow align="flex-start" gap="sm">
          <DateField label={t('pomace.spreading.ordinance_issued_on')} required value={form.issued_on} max={millToday()} onChange={set('issued_on')}
            data-test-subj="spreading-ordinance-issued_on" />
          <DateField label={t('pomace.spreading.period_from')} required value={form.valid_from} onChange={set('valid_from')} data-test-subj="spreading-ordinance-valid_from" />
          <DateField label={t('pomace.spreading.period_to')} description={t('pomace.optional')} value={form.valid_to} onChange={set('valid_to')}
            data-test-subj="spreading-ordinance-valid_to" />
        </Group>
        <Checkbox label={t('pomace.spreading.ordinance_suspended')} checked={form.suspended} onChange={(event) => set('suspended')(event.currentTarget.checked)}
          data-test-subj="spreading-ordinance-suspended" />
        <Group grow align="flex-start" gap="sm">
          {MATERIALS.map((material) => (
            <DecimalInput key={material} label={t('pomace.spreading.ordinance_limit', { material: t(`pomace.spreading.materials.${material}`) })}
              description={t('pomace.optional')} unit="m³/ha" value={form[LIMIT_FIELDS[material]]}
              error={form[LIMIT_FIELDS[material]] !== '' && !limits[LIMIT_FIELDS[material]]} onChange={set(LIMIT_FIELDS[material])}
              data-test-subj={`spreading-ordinance-${LIMIT_FIELDS[material]}`} />
          ))}
        </Group>
        <TextInput label={t('pomace.inventory.notes')} description={`${t('pomace.optional')} ${t('credits.no_personal_data')}`} maxLength={1000} value={form.notes}
          onChange={(event) => set('notes')(event.currentTarget.value)} data-test-subj="spreading-ordinance-notes" />
      </Stack>
    </FormPanel>
  )
}
