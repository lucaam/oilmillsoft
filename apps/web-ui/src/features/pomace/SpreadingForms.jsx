import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiButtonIcon,
  EuiCallOut,
  EuiCheckbox,
  EuiFieldText,
  EuiFilePicker,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import { ApiError, apiFetch } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { newIdempotencyKey } from '../credits/creditsApi'
import {
  EXCLUSIONS, MATERIALS, PROFESSIONALS, SPREADING, TENURES, cadastre, errorText, m3Text, parseHa, parseM3, writeBody,
} from './pomaceApi'

// The forms of the spreading tab (docs/specs/parere-ondata-g.md §2.3): a plot (`spreading-parcel-*`:
// cadastre, hectares and SAU, holder, title, the five exclusions of L. 574/1996 art. 5 with the
// day of their check), a notice to the mayor (`spreading-notice-*`: one comune, the period, the
// form, the plots with the planned m³ per material), its sending (`spreading-send-*`: the day and
// the protocol), its technical report (`spreading-report-*`, the protected archive) and a spreading
// (`spreading-event-*`: the plot, the material, the m³, the container of the water, the notice;
// the server refuses or warns by code). Each submits once (an Idempotency-Key kept for a retry of
// the same body) and closes only after an answer `ok`.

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

function Footer({ testSubj, busy, disabled, onSave, onClose, saveText }) {
  const { t } = useTranslation()
  return (
    <EuiFlexGroup justifyContent="spaceBetween">
      <EuiFlexItem grow={false}><EuiButtonEmpty onClick={onClose} data-test-subj={`${testSubj}-cancel`}>{t('pomace.cancel')}</EuiButtonEmpty></EuiFlexItem>
      <EuiFlexItem grow={false}>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={disabled} onClick={onSave} data-test-subj={`${testSubj}-save`}>{saveText || t('pomace.save')}</EuiButton>
        </OnlineOnly>
      </EuiFlexItem>
    </EuiFlexGroup>
  )
}

function Errors({ error, testSubj }) {
  if (!error) return null
  return <><EuiSpacer size="s" /><EuiCallOut color="danger" size="s" title={error} data-test-subj={`${testSubj}-error`} /></>
}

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
    <EuiFormRow label={label} fullWidth>
      <EuiFieldText fullWidth value={form[field] ?? ''} onChange={(event) => set(field)(event.target.value)} data-test-subj={`spreading-parcel-${field}`} {...extra} />
    </EuiFormRow>
  )
  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus data-test-subj="spreading-parcel-flyout">
      <EuiFlyoutHeader hasBorder><EuiTitle size="s"><h2>{parcel ? t('pomace.spreading.edit_parcel') : t('pomace.spreading.new_parcel')}</h2></EuiTitle></EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiText size="xs" color="subdued"><p>{t('pomace.spreading.privacy')}</p></EuiText>
        {text('comune_code', t('pomace.spreading.comune'), { maxLength: 6 })}
        <EuiFlexGroup gutterSize="s">
          <EuiFlexItem>{text('section', t('pomace.spreading.section'), { maxLength: 4 })}</EuiFlexItem>
          <EuiFlexItem>{text('sheet', t('pomace.spreading.sheet'), { maxLength: 10 })}</EuiFlexItem>
          <EuiFlexItem>{text('parcel', t('pomace.spreading.parcel'), { maxLength: 20 })}</EuiFlexItem>
        </EuiFlexGroup>
        <EuiFlexGroup gutterSize="s">
          <EuiFlexItem>{text('area_ha', t('pomace.spreading.area'), { inputMode: 'decimal', append: 'ha' })}</EuiFlexItem>
          <EuiFlexItem>{text('utilized_area_ha', t('pomace.spreading.sau'), { inputMode: 'decimal', append: 'ha' })}</EuiFlexItem>
        </EuiFlexGroup>
        <EuiFormRow label={t('pomace.spreading.holder')} helpText={t('pomace.optional')} fullWidth>
          <CustomerComboBox value={form.holder_id} onChange={(value) => set('holder_id')(value ? String(value) : '')} data-test-subj="spreading-parcel-holder" />
        </EuiFormRow>
        {!form.holder_id && text('holder_text', t('pomace.spreading.holder_text'), { maxLength: 200 })}
        <EuiFormRow label={t('pomace.spreading.tenure')} fullWidth>
          <EuiSelect fullWidth options={TENURES.map((value) => ({ value, text: t(`pomace.spreading.tenures.${value || 'none'}`) }))} value={form.tenure}
            onChange={(event) => set('tenure')(event.target.value)} data-test-subj="spreading-parcel-tenure" />
        </EuiFormRow>
        <EuiSpacer size="s" />
        <EuiTitle size="xxs"><h4>{t('pomace.spreading.exclusions_title')}</h4></EuiTitle>
        {EXCLUSIONS.map((field) => (
          <EuiCheckbox key={field} id={`spreading-parcel-${field}`} label={t(`pomace.spreading.exclusion_fields.${field}`)} checked={Boolean(form[field])}
            onChange={(event) => set(field)(event.target.checked)} data-test-subj={`spreading-parcel-${field}`} />
        ))}
        {text('exclusions_checked_on', t('pomace.spreading.checked_on'), { type: 'date', max: millToday() })}
        <EuiCheckbox id="spreading-parcel-active" label={t('pomace.water.active')} checked={form.is_active}
          onChange={(event) => set('is_active')(event.target.checked)} data-test-subj="spreading-parcel-is_active" />
        <Errors error={error} testSubj="spreading-parcel" />
      </EuiFlyoutBody>
      <EuiFlyoutFooter><Footer testSubj="spreading-parcel" busy={busy} disabled={invalid} onSave={submit} onClose={onClose} /></EuiFlyoutFooter>
    </EuiFlyout>
  )
}

const emptyPlot = () => ({ parcel_id: '', material: 'vegetation_water', planned_m3: '' })

export function NoticeFlyout({ notice, parcels, onClose, onSaved }) {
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
  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus data-test-subj="spreading-notice-flyout">
      <EuiFlyoutHeader hasBorder><EuiTitle size="s"><h2>{notice ? t('pomace.spreading.edit_notice') : t('pomace.spreading.new_notice')}</h2></EuiTitle></EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiText size="xs" color="subdued"><p>{t('pomace.spreading.notice_help')}</p></EuiText>
        <EuiFormRow label={t('pomace.spreading.comune')} fullWidth>
          <EuiSelect fullWidth options={comunes.map((value) => ({ value, text: value }))} value={form.comune_code}
            onChange={(event) => { set('comune_code')(event.target.value); setPlots([emptyPlot()]) }} data-test-subj="spreading-notice-comune" />
        </EuiFormRow>
        <EuiFormRow label={t('pomace.spreading.recipient')} fullWidth>
          <EuiFieldText fullWidth maxLength={200} value={form.recipient} onChange={(event) => set('recipient')(event.target.value)} data-test-subj="spreading-notice-recipient" />
        </EuiFormRow>
        <EuiFlexGroup gutterSize="s">
          <EuiFlexItem><EuiFormRow label={t('pomace.spreading.period_from')}>
            <EuiFieldText type="date" value={form.period_from} onChange={(event) => set('period_from')(event.target.value)} data-test-subj="spreading-notice-from" />
          </EuiFormRow></EuiFlexItem>
          <EuiFlexItem><EuiFormRow label={t('pomace.spreading.period_to')}>
            <EuiFieldText type="date" value={form.period_to} onChange={(event) => set('period_to')(event.target.value)} data-test-subj="spreading-notice-to" />
          </EuiFormRow></EuiFlexItem>
          <EuiFlexItem><EuiFormRow label={t('pomace.spreading.form')}>
            <EuiSelect options={['', 'AV1', 'AVS'].map((value) => ({ value, text: value || t('pomace.spreading.form_auto') }))} value={form.form}
              onChange={(event) => set('form')(event.target.value)} data-test-subj="spreading-notice-form" />
          </EuiFormRow></EuiFlexItem>
        </EuiFlexGroup>
        <EuiSpacer size="s" />
        <EuiTitle size="xxs"><h4>{t('pomace.spreading.plots')}</h4></EuiTitle>
        {plots.map((plot, index) => (
          <EuiFlexGroup key={index} gutterSize="s" alignItems="flexEnd" responsive={false}>
            <EuiFlexItem><EuiFormRow label={t('pomace.spreading.parcel_label')}>
              <EuiSelect hasNoInitialSelection options={ofComune.map((row) => ({ value: String(row.id), text: `${cadastre(row)} · ${row.area_ha} ha` }))}
                value={plot.parcel_id} onChange={(event) => setPlot(index, 'parcel_id')(event.target.value)} data-test-subj={`spreading-notice-plot-parcel-${index}`} />
            </EuiFormRow></EuiFlexItem>
            <EuiFlexItem><EuiFormRow label={t('pomace.spreading.material')}>
              <EuiSelect options={MATERIALS.map((value) => ({ value, text: t(`pomace.spreading.materials.${value}`) }))} value={plot.material}
                onChange={(event) => setPlot(index, 'material')(event.target.value)} data-test-subj={`spreading-notice-plot-material-${index}`} />
            </EuiFormRow></EuiFlexItem>
            <EuiFlexItem><EuiFormRow label={t('pomace.spreading.planned')}>
              <EuiFieldText inputMode="decimal" append="m³" value={plot.planned_m3} onChange={(event) => setPlot(index, 'planned_m3')(event.target.value)}
                data-test-subj={`spreading-notice-plot-m3-${index}`} />
            </EuiFormRow></EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiButtonIcon iconType="trash" aria-label={t('pomace.spreading.remove_plot')} isDisabled={plots.length === 1}
                onClick={() => { reset(); setPlots((previous) => previous.filter((_plot, at) => at !== index)) }} data-test-subj={`spreading-notice-plot-remove-${index}`} />
            </EuiFlexItem>
          </EuiFlexGroup>
        ))}
        <EuiButtonEmpty size="s" iconType="plusInCircle" onClick={() => { reset(); setPlots((previous) => [...previous, emptyPlot()]) }} data-test-subj="spreading-notice-plot-add">
          {t('pomace.spreading.add_plot')}
        </EuiButtonEmpty>
        <EuiFormRow label={t('pomace.inventory.notes')} helpText={t('pomace.optional')} fullWidth>
          <EuiFieldText fullWidth maxLength={1000} value={form.notes} onChange={(event) => set('notes')(event.target.value)} data-test-subj="spreading-notice-notes" />
        </EuiFormRow>
        <Errors error={error} testSubj="spreading-notice" />
      </EuiFlyoutBody>
      <EuiFlyoutFooter><Footer testSubj="spreading-notice" busy={busy} disabled={invalid} onSave={submit} onClose={onClose} /></EuiFlyoutFooter>
    </EuiFlyout>
  )
}

function Modal({ title, testSubj, busy, error, disabled, onSave, onClose, saveText, children }) {
  return (
    <EuiModal onClose={onClose} data-test-subj={`${testSubj}-modal`}>
      <EuiModalHeader><EuiModalHeaderTitle>{title}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>{children}<Errors error={error} testSubj={testSubj} /></EuiModalBody>
      <EuiModalFooter><Footer testSubj={testSubj} busy={busy} disabled={disabled} onSave={onSave} onClose={onClose} saveText={saveText} /></EuiModalFooter>
    </EuiModal>
  )
}

export function SendModal({ notice, onClose, onSaved }) {
  const { t } = useTranslation()
  const [sentOn, setSentOn] = useState(millToday())
  const [protocol, setProtocol] = useState('')
  const [protocolDate, setProtocolDate] = useState('')
  const { busy, error, save, reset } = useSave(onSaved)
  return (
    <Modal title={t('pomace.spreading.send_title')} testSubj="spreading-send" busy={busy} error={error} disabled={!sentOn} onClose={onClose}
      saveText={t('pomace.spreading.send')}
      onSave={() => save(`${SPREADING.notices}${notice.id}/send/`, 'POST', { sent_on: sentOn, protocol_number: protocol.trim(), protocol_date: protocolDate || null },
        'pomace.spreading.send_failed')}>
      <EuiText size="s"><p>{t('pomace.spreading.send_help')}</p></EuiText>
      <EuiFormRow label={t('pomace.spreading.sent_on')}>
        <EuiFieldText type="date" value={sentOn} max={millToday()} onChange={(event) => { reset(); setSentOn(event.target.value) }} data-test-subj="spreading-send-date" />
      </EuiFormRow>
      <EuiFormRow label={t('pomace.spreading.protocol')} helpText={t('pomace.optional')}>
        <EuiFieldText value={protocol} maxLength={40} onChange={(event) => { reset(); setProtocol(event.target.value) }} data-test-subj="spreading-send-protocol" />
      </EuiFormRow>
      <EuiFormRow label={t('pomace.spreading.protocol_date')} helpText={t('pomace.optional')}>
        <EuiFieldText type="date" value={protocolDate} onChange={(event) => { reset(); setProtocolDate(event.target.value) }} data-test-subj="spreading-send-protocol-date" />
      </EuiFormRow>
    </Modal>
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
    <Modal title={t('pomace.spreading.report_title')} testSubj="spreading-report" busy={busy} error={error} disabled={!file} onClose={onClose}
      onSave={() => save(`${SPREADING.notices}${notice.id}/report/`, 'POST', writeBody({ professional_kind: kind, professional_registration: registration.trim(),
        report_date: day }, { report_file: file }), 'pomace.spreading.report_failed')}>
      <EuiText size="s"><p>{t('pomace.spreading.report_help')}</p></EuiText>
      <EuiFormRow label={t('pomace.spreading.report_file')}>
        <EuiFilePicker accept="application/pdf,application/pkcs7-mime" initialPromptText={t('pomace.choose_file')}
          onChange={(files) => { reset(); setFile(files?.[0] ?? null) }} data-test-subj="spreading-report-file" />
      </EuiFormRow>
      <EuiFormRow label={t('pomace.spreading.professional')}>
        <EuiSelect options={PROFESSIONALS.map((value) => ({ value, text: t(`pomace.spreading.professionals.${value || 'none'}`) }))} value={kind}
          onChange={(event) => { reset(); setKind(event.target.value) }} data-test-subj="spreading-report-kind" />
      </EuiFormRow>
      <EuiFormRow label={t('pomace.spreading.registration')}>
        <EuiFieldText value={registration} maxLength={80} onChange={(event) => { reset(); setRegistration(event.target.value) }} data-test-subj="spreading-report-registration" />
      </EuiFormRow>
      <EuiFormRow label={t('pomace.spreading.report_date')}>
        <EuiFieldText type="date" value={day} max={millToday()} onChange={(event) => { reset(); setDay(event.target.value) }} data-test-subj="spreading-report-date" />
      </EuiFormRow>
    </Modal>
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
  const { busy, error, save, reset } = useSave(onSaved)
  const amount = parseM3(m3)
  const water = material === 'vegetation_water'
  const covering = notices.filter((notice) => notice.plots.some((plot) => String(plot.parcel_id) === parcelId && plot.material === material))
  const changed = (setter) => (value) => { reset(); setter(value) }
  const submit = () => save(SPREADING.events, 'POST', {
    parcel_id: Number(parcelId), material, m3: amount, spread_on: day, ...(noticeId ? { notice_id: Number(noticeId) } : {}),
    ...(water && containerId ? { container_id: Number(containerId) } : {}), transport_document: transport.trim(), vehicle_plate: plate.trim(),
    performed_by_text: performer.trim(),
  }, 'pomace.spreading.event_failed')
  return (
    <Modal title={t('pomace.spreading.new_event')} testSubj="spreading-event" busy={busy} error={error} disabled={!amount || !parcelId} onSave={submit} onClose={onClose}>
      <EuiFormRow label={t('pomace.spreading.parcel_label')}>
        <EuiSelect options={parcels.map((row) => ({ value: String(row.id), text: `${row.comune_code} · ${cadastre(row)}${row.is_excluded ? ` (${t('pomace.spreading.excluded_short')})` : ''}` }))}
          value={parcelId} onChange={(event) => changed(setParcelId)(event.target.value)} data-test-subj="spreading-event-parcel" />
      </EuiFormRow>
      <EuiFormRow label={t('pomace.spreading.material')}>
        <EuiSelect options={MATERIALS.map((value) => ({ value, text: t(`pomace.spreading.materials.${value}`) }))} value={material}
          onChange={(event) => changed(setMaterial)(event.target.value)} data-test-subj="spreading-event-material" />
      </EuiFormRow>
      <EuiFlexGroup gutterSize="s">
        <EuiFlexItem><EuiFormRow label={t('pomace.water.m3')} isInvalid={m3 !== '' && !amount}>
          <EuiFieldText inputMode="decimal" append="m³" value={m3} onChange={(event) => changed(setM3)(event.target.value)} data-test-subj="spreading-event-m3" />
        </EuiFormRow></EuiFlexItem>
        <EuiFlexItem><EuiFormRow label={t('pomace.columns.date')}>
          <EuiFieldText type="date" value={day} max={millToday()} onChange={(event) => changed(setDay)(event.target.value)} data-test-subj="spreading-event-date" />
        </EuiFormRow></EuiFlexItem>
      </EuiFlexGroup>
      <EuiFormRow label={t('pomace.spreading.notice')} helpText={t('pomace.spreading.notice_auto')}>
        <EuiSelect options={[{ value: '', text: t('pomace.spreading.notice_any') },
          ...covering.map((notice) => ({ value: String(notice.id), text: `#${notice.id} · ${notice.sent_on}${notice.protocol_number ? ` · ${notice.protocol_number}` : ''}` }))]}
        value={noticeId} onChange={(event) => changed(setNoticeId)(event.target.value)} data-test-subj="spreading-event-notice" />
      </EuiFormRow>
      {water && (
        <EuiFormRow label={t('pomace.water.container')} helpText={t('pomace.spreading.container_help')}>
          <EuiSelect options={[{ value: '', text: t('pomace.spreading.no_container') },
            ...containers.map((row) => ({ value: String(row.id), text: `${row.code} · ${m3Text(row.stock_m3)}` }))]}
          value={containerId} onChange={(event) => changed(setContainerId)(event.target.value)} data-test-subj="spreading-event-container" />
        </EuiFormRow>
      )}
      <EuiFlexGroup gutterSize="s">
        <EuiFlexItem><EuiFormRow label={t('pomace.water.transport_document')}>
          <EuiFieldText value={transport} maxLength={60} onChange={(event) => changed(setTransport)(event.target.value)} data-test-subj="spreading-event-transport" />
        </EuiFormRow></EuiFlexItem>
        <EuiFlexItem><EuiFormRow label={t('pomace.spreading.plate')}>
          <EuiFieldText value={plate} maxLength={16} onChange={(event) => changed(setPlate)(event.target.value)} data-test-subj="spreading-event-plate" />
        </EuiFormRow></EuiFlexItem>
      </EuiFlexGroup>
      <EuiFormRow label={t('pomace.spreading.performer')} helpText={t('pomace.optional')}>
        <EuiFieldText value={performer} maxLength={120} onChange={(event) => changed(setPerformer)(event.target.value)} data-test-subj="spreading-event-performer" />
      </EuiFormRow>
    </Modal>
  )
}
