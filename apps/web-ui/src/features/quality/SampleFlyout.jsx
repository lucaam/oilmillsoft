import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Loader, NativeSelect, SimpleGrid, Textarea, TextInput } from '@mantine/core'
import { apiFetch, fetchAll } from '../../lib/api'
import { formatKg, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, DecimalInput, ErrorAlert, FormDrawer } from '../../ui'
import useStockTanks from '../stock/useStockTanks'
import { useIdempotentSend } from '../sian/sianApi'
import { PURPOSES, decimalText, paths, qualityErrorText } from './qualityApi'

const MILL = 'mill'
const SUBJECTS = Object.freeze(['tank', 'partita', 'lot'])
// the fields a refusal of the server can name: its message goes under the field
const FIELDS = Object.freeze(['tank_id', 'owner', 'customer_id', 'ticket_id', 'bottling_run_id', 'sampled_at', 'purpose', 'operator_aliquot_location',
  'laboratory_id', 'sent_to_lab_on', 'aliquot_count', 'represented_kg', 'method', 'seal_numbers', 'sampling_point', 'sampled_by_text'])
const unchosen = (value, label) => (value ? [] : [{ value: '', label, disabled: true }])

// The body of a new sample (POST /quality/samples/) from the form, null while incomplete: the
// subject (a tank and its owner, a partita or a lot), when (local day and time), the purpose,
// the laboratory and the shipping day, the method, aliquots and seals, the sampling point, the kg
// represented (empty: the server takes the stock at that moment), where the operator's aliquot is
// kept (required by an official control), the notes.
export function sampleBody(form) {
  const body = { purpose: form.purpose }
  if (form.subject === 'tank') {
    if (!form.tank_id || !form.owner) return null
    body.tank_id = Number(form.tank_id)
    body.customer_id = form.owner === MILL ? null : Number(form.owner)
  } else if (form.subject === 'partita') {
    if (!form.ticket_id) return null
    body.ticket_id = Number(form.ticket_id)
  } else {
    if (!form.bottling_run_id) return null
    body.bottling_run_id = Number(form.bottling_run_id)
  }
  if (!PURPOSES.includes(form.purpose)) return null
  // a day without a time: now when it is today, noon of another day (the server's rule)
  if (form.day && form.time) body.sampled_at = `${form.day}T${form.time}:00`
  else if (form.day && form.day !== millToday()) body.sampled_at = form.day
  const aliquots = Number(form.aliquot_count)
  if (!Number.isInteger(aliquots) || aliquots < 1 || aliquots > 20) return null
  body.aliquot_count = aliquots
  if (form.represented_kg.trim()) {
    const kg = decimalText(form.represented_kg, 2)
    if (!kg || Number(kg) <= 0) return null
    body.represented_kg = kg
  }
  for (const field of ['method', 'seal_numbers', 'sampling_point', 'sampled_by_text', 'operator_aliquot_location', 'notes']) {
    if (form[field].trim()) body[field] = form[field].trim()
  }
  if (form.purpose === 'official_control' && !body.operator_aliquot_location) return null
  if (form.laboratory_id) body.laboratory_id = Number(form.laboratory_id)
  if (form.sent_to_lab_on) {
    if (!body.laboratory_id) return null
    body.sent_to_lab_on = form.sent_to_lab_on
  }
  return body
}

// "Nuovo campione": the subject (a tank with its owner, a partita, a lot), day and time, purpose,
// laboratory and shipping day, method, aliquots, seals, point, who took it, the operator's aliquot
// (an official control), kg represented, notes. POST /quality/samples/ with an Idempotency-Key:
// the code of the campaign comes back (`onDone(sample)`); a refusal on its field or above the
// buttons. No undo: a sample is voided.
export default function SampleFlyout({ laboratories = [], initialTankId = '', onClose, onDone }) {
  const { t } = useTranslation()
  const { tanks, loading: tanksLoading } = useStockTanks()
  const [millings, setMillings] = useState([])
  const [lots, setLots] = useState([])
  const [form, setForm] = useState({
    subject: 'tank', tank_id: initialTankId ? String(initialTankId) : '', owner: '', ticket_id: '', bottling_run_id: '',
    purpose: 'classification', day: millToday(), time: '', laboratory_id: '', sent_to_lab_on: '', method: 'EN ISO 5555',
    aliquot_count: '1', seal_numbers: '', sampling_point: '', sampled_by_text: '', operator_aliquot_location: '', represented_kg: '', notes: '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [errorOn, setErrorOn] = useState(null)
  const [choicesError, setChoicesError] = useState('')
  const sender = useIdempotentSend()

  // the partite and the lots to choose from, read when that subject is chosen; a failed read says
  // so, never an empty choice
  useEffect(() => {
    const controller = new AbortController()
    const failed = (fallbackKey) => (err) => {
      if (err?.name !== 'AbortError') setChoicesError(qualityErrorText(err, fallbackKey))
    }
    setChoicesError('')
    if (form.subject === 'partita' && millings.length === 0) {
      apiFetch(`${paths.millings}?page_size=100`, { signal: controller.signal }).then((data) => setMillings(data?.results ?? []))
        .catch(failed('quality.samples.millings_failed'))
    }
    if (form.subject === 'lot' && lots.length === 0) {
      fetchAll('/bottling/lots/?open=1', { signal: controller.signal }).then((data) => setLots(Array.isArray(data) ? data : []))
        .catch(failed('quality.samples.lots_failed'))
    }
    return () => controller.abort()
  }, [form.subject, millings.length, lots.length])

  const set = (name) => (value) => {
    setForm((previous) => ({ ...previous, [name]: value, ...(name === 'tank_id' ? { owner: '' } : {}) }))
    setError('')
    setErrorOn(null)
  }
  const fromEvent = (name) => (event) => set(name)(event.currentTarget.value)
  const tank = tanks.find((item) => String(item.id) === form.tank_id) ?? null
  const owners = useMemo(() => (tank?.owners ?? []).filter((owner) => Number(owner.kg) > 0), [tank])
  const body = sampleBody(form)

  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy || !body) return
    setBusy(true)
    try {
      const sample = await sender.send(`sample:${JSON.stringify(body)}`, (idempotencyKey) => apiFetch(paths.samples, { method: 'POST', body, idempotencyKey }))
      onDone?.(sample)
    } catch (err) {
      const field = err?.data?.field
      setErrorOn(field ?? (err?.code === 'no_stock' ? 'owner' : null))
      setError(qualityErrorText(err, 'quality.samples.failed'))
    } finally {
      setBusy(false)
    }
  }

  const rowError = (name) => (errorOn === name ? error : null)
  const text = (name, max, subj) => (
    <TextInput label={t(`quality.samples.fields.${name}`)} maxLength={max} value={form[name]} onChange={fromEvent(name)} error={rowError(name)} data-test-subj={subj} />
  )
  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="quality-sample-cancel">{t('quality.cancel')}</Button>
      <OnlineOnly>
        <Button variant="filled" loading={busy} disabled={busy || !body} onClick={submit} data-test-subj="quality-sample-save">{t('quality.samples.save')}</Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer title={t('quality.samples.new_title')} onClose={onClose} onSubmit={submit} busy={busy} footer={footer} data-test-subj="quality-sample-flyout">
      <NativeSelect label={t('quality.samples.fields.subject')} value={form.subject} onChange={fromEvent('subject')}
        data={SUBJECTS.map((value) => ({ value, label: t(`quality.samples.subjects.${value}`) }))} data-test-subj="quality-sample-subject" />
      {form.subject === 'tank' && (
        <>
          <NativeSelect label={t('quality.samples.fields.tank')} value={form.tank_id} onChange={fromEvent('tank_id')}
            data={[...unchosen(form.tank_id, t('quality.choose')), ...tanks.map((item) => ({ value: String(item.id), label: `${item.code}${item.name ? ` · ${item.name}` : ''}` }))]}
            rightSection={tanksLoading ? <Loader size="xs" /> : undefined} error={rowError('tank_id')} data-test-subj="quality-sample-tank" />
          <NativeSelect label={t('quality.samples.fields.owner')} description={t('quality.samples.owner_help')} value={form.owner} disabled={!form.tank_id}
            onChange={fromEvent('owner')}
            data={[{ value: '', label: '—' }, ...owners.map((owner) => ({
              value: owner.customer_id == null ? MILL : String(owner.customer_id),
              label: `${owner.customer_id == null ? t('quality.mill') : owner.customer_number} · ${formatKg(owner.kg)}`,
            }))]}
            error={rowError('owner') ?? rowError('customer_id')} data-test-subj="quality-sample-owner" />
        </>
      )}
      {form.subject === 'partita' && (
        <NativeSelect label={t('quality.samples.fields.ticket')} value={form.ticket_id} onChange={fromEvent('ticket_id')}
          data={[...unchosen(form.ticket_id, t('quality.choose')), ...millings.map((item) => ({ value: String(item.ticket_id), label: t('quality.samples.ticket_option', { number: item.queue_number, customer: item.customer_number ?? '—' }) }))]}
          error={rowError('ticket_id')} data-test-subj="quality-sample-ticket" />
      )}
      {form.subject === 'lot' && (
        <NativeSelect label={t('quality.samples.fields.lot')} value={form.bottling_run_id} onChange={fromEvent('bottling_run_id')}
          data={[...unchosen(form.bottling_run_id, t('quality.choose')), ...lots.map((item) => ({ value: String(item.id), label: item.lot_code }))]}
          error={rowError('bottling_run_id')} data-test-subj="quality-sample-lot" />
      )}
      <ErrorAlert error={form.subject === 'tank' ? '' : choicesError} data-test-subj="quality-sample-choices-error" />
      <SimpleGrid cols={2} spacing="sm">
        <DateField label={t('quality.samples.fields.day')} max={millToday()} value={form.day} onChange={set('day')} error={rowError('sampled_at')} data-test-subj="quality-sample-day" />
        <TextInput type="time" label={t('quality.samples.fields.time')} description={t('quality.samples.time_help')} value={form.time} onChange={fromEvent('time')}
          data-test-subj="quality-sample-time" />
      </SimpleGrid>
      <NativeSelect label={t('quality.samples.fields.purpose')} value={form.purpose} onChange={fromEvent('purpose')}
        data={PURPOSES.map((value) => ({ value, label: t(`quality.purposes.${value}`) }))} error={rowError('purpose')} data-test-subj="quality-sample-purpose" />
      {form.purpose === 'official_control' && (
        <TextInput label={t('quality.samples.fields.operator_aliquot_location')} description={t('quality.samples.aliquot_help')} maxLength={200}
          value={form.operator_aliquot_location} onChange={fromEvent('operator_aliquot_location')} error={rowError('operator_aliquot_location')}
          data-test-subj="quality-sample-aliquot-location" />
      )}
      <SimpleGrid cols={2} spacing="sm">
        <NativeSelect label={t('quality.samples.fields.laboratory')} value={form.laboratory_id} onChange={fromEvent('laboratory_id')}
          data={[{ value: '', label: '—' }, ...laboratories.filter((item) => item.is_active).map((item) => ({ value: String(item.id), label: item.name }))]}
          error={rowError('laboratory_id')} data-test-subj="quality-sample-laboratory" />
        <DateField label={t('quality.samples.fields.sent_to_lab_on')} max={millToday()} value={form.sent_to_lab_on} onChange={set('sent_to_lab_on')}
          error={rowError('sent_to_lab_on')} data-test-subj="quality-sample-sent" />
      </SimpleGrid>
      <SimpleGrid cols={2} spacing="sm">
        <TextInput type="number" min={1} max={20} label={t('quality.samples.fields.aliquot_count')} value={form.aliquot_count} onChange={fromEvent('aliquot_count')}
          error={rowError('aliquot_count')} data-test-subj="quality-sample-aliquots" />
        <DecimalInput label={t('quality.samples.fields.represented_kg')} description={t('quality.samples.kg_help')} unit="kg" value={form.represented_kg}
          onChange={set('represented_kg')} error={rowError('represented_kg')} data-test-subj="quality-sample-kg" />
      </SimpleGrid>
      {text('method', 60, 'quality-sample-method')}
      {text('seal_numbers', 200, 'quality-sample-seals')}
      {text('sampling_point', 120, 'quality-sample-point')}
      {text('sampled_by_text', 120, 'quality-sample-by')}
      <Textarea label={t('quality.samples.fields.notes')} autosize minRows={2} maxLength={2000} value={form.notes} onChange={fromEvent('notes')}
        data-test-subj="quality-sample-notes" />
      {error && !FIELDS.includes(errorOn) && <ErrorAlert error={error} data-test-subj="quality-sample-error" />}
    </FormDrawer>
  )
}
