import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileInput, Group, NativeSelect, Stack, Text, TextInput, Textarea } from '@mantine/core'
import { apiFetch } from '../../lib/api'
import { apiDecimal, millTimeNow, millToday } from '../../lib/format'
import { DateField, DecimalInput } from '../../ui'
import FormPanel from '../byproducts/FormPanel'
import { ENTRIES_PATH, OUTCOMES, errorText, fieldErrors, formBody, instantOf, isFuture, loadTanks, parseCelsius } from './haccpApi'

const NOTES_MAX = 2000
const SHORT_MAX = 120

// A new entry of `register` (haccp.write): the day and time of the mill (never in the future), the
// area or equipment, a tank, the values of the register's own fields (the temperature with one
// decimal), the outcome (the storage room's is computed from the thresholds when left empty), the
// operator, the notes and an attachment sent as multipart to the protected archive. The server's
// errors per field land on their fields. Props: { register, onClose, onSaved(entry) }
export default function EntryFlyout({ register, onClose, onSaved }) {
  const { t } = useTranslation()
  const fields = useMemo(() => register.fields ?? [], [register.fields])
  const [day, setDay] = useState(millToday())
  const [clock, setClock] = useState(millTimeNow())
  const [area, setArea] = useState('')
  const [tankId, setTankId] = useState('')
  const [tanks, setTanks] = useState([])
  const [values, setValues] = useState({})
  const [outcome, setOutcome] = useState('')
  const [operator, setOperator] = useState('')
  const [notes, setNotes] = useState('')
  const [file, setFile] = useState(null)
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [serverErrors, setServerErrors] = useState({})

  useEffect(() => {
    let alive = true
    // unread, the tank stays optional and empty
    loadTanks().then((rows) => { if (alive) setTanks(rows.filter((tank) => !tank.retired_at)) }).catch(() => {})
    return () => { alive = false }
  }, [])

  const setValue = (name) => (value) => {
    setValues((previous) => ({ ...previous, [name]: value }))
    setServerErrors((previous) => ({ ...previous, [name]: undefined }))
  }

  // the client's own checks: required fields, a number where a number goes, no future
  const localErrors = {}
  for (const field of fields) {
    const value = String(values[field.name] ?? '').trim()
    if (!value) {
      if (field.required) localErrors[field.name] = t('haccp.entry.required')
      continue
    }
    if (field.type === 'decimal' && field.name === 'celsius' && parseCelsius(value) === null) localErrors[field.name] = t('haccp.entry.invalid_number')
    if (field.type === 'decimal' && field.name !== 'celsius' && !/^\d+([.,]\d{1,2})?$/.test(value)) localErrors[field.name] = t('haccp.entry.invalid_number')
    if (field.type === 'integer' && !/^\d+$/.test(value)) localErrors[field.name] = t('haccp.entry.invalid_number')
  }
  const future = isFuture(day, clock)
  const dateMissing = !instantOf(day, clock)
  const areaMissing = register.area_required && !area.trim()
  const outcomeMissing = register.outcome_required && !outcome
  const valid = !future && !dateMissing && !areaMissing && !outcomeMissing && Object.keys(localErrors).length === 0

  const save = async () => {
    setSubmitted(true)
    if (!valid || busy) return
    const cleaned = {}
    for (const field of fields) {
      const value = String(values[field.name] ?? '').trim()
      if (!value) continue
      if (field.type === 'integer') cleaned[field.name] = Number(value)
      else if (field.type === 'decimal') cleaned[field.name] = apiDecimal(value)
      else cleaned[field.name] = value
    }
    const body = {
      register: register.code,
      occurred_at: instantOf(day, clock),
      area: area.trim(),
      values: cleaned,
      outcome,
      operator_text: operator.trim(),
      notes: notes.trim(),
      ...(tankId ? { tank_id: Number(tankId) } : {}),
    }
    setBusy(true)
    setError('')
    setServerErrors({})
    try {
      const entry = await apiFetch(ENTRIES_PATH, { method: 'POST', body: file ? formBody(body, file, 'attachment') : body })
      onSaved?.(entry)
    } catch (err) {
      setServerErrors(fieldErrors(err))
      setError(errorText(err, 'haccp.entry.save_failed'))
      setBusy(false)
    }
  }

  const fieldError = (name) => serverErrors[name] || (submitted ? localErrors[name] : undefined)
  const input = (field) => {
    const common = {
      label: t(`haccp.fields.${field.name}`),
      required: field.required,
      description: t(`haccp.field_help.${field.name}`, { defaultValue: '' }) || undefined,
      value: values[field.name] ?? '',
      error: fieldError(field.name),
      onChange: (event) => setValue(field.name)(event.currentTarget.value),
      'data-test-subj': `haccp-entry-field-${field.name}`,
    }
    if (field.type === 'choice') {
      return <NativeSelect key={field.name} {...common} data={[{ value: '', label: '—' }, ...field.choices.map((choice) => ({ value: choice, label: t(`haccp.choices.${field.name}.${choice}`) }))]} />
    }
    if (field.type === 'integer') return <TextInput key={field.name} {...common} type="number" min={field.min} max={field.max} step={1} />
    if (field.type === 'date') return <TextInput key={field.name} {...common} type="date" />
    if (field.type === 'decimal') {
      const celsius = field.name === 'celsius'
      return (
        <DecimalInput key={field.name} {...common} onChange={setValue(field.name)} maxLength={field.max_length}
          allowNegative={celsius} unit={celsius ? '°C' : undefined} />
      )
    }
    return <TextInput key={field.name} {...common} maxLength={field.max_length} />
  }

  return (
    <FormPanel title={t('haccp.entry.title', { register: register.name })} size="md" testSubj="haccp-entry" panelTestSubj="haccp-entry-flyout"
      busy={busy} error={error} saveLabel={t('haccp.entry.save')} onSave={save} onClose={onClose} submitOnEnter>
      <Stack gap="sm">
        <Group grow align="flex-start" gap="sm">
          <DateField label={t('haccp.entry.date')} required max={millToday()} value={day} onChange={setDay}
            error={submitted && future ? t('haccp.errors.date_in_future') : submitted && dateMissing ? t('haccp.entry.required') : undefined}
            data-test-subj="haccp-entry-date" />
          <TextInput type="time" label={t('haccp.entry.time')} value={clock} onChange={(event) => setClock(event.currentTarget.value)} data-test-subj="haccp-entry-time" />
        </Group>
        <TextInput label={t(`haccp.area.${register.code}`, { defaultValue: t('haccp.area.default') })} required={register.area_required} maxLength={SHORT_MAX}
          value={area} error={submitted && areaMissing ? t('haccp.entry.required') : undefined} onChange={(event) => setArea(event.currentTarget.value)}
          data-test-subj="haccp-entry-area" />
        <NativeSelect label={t('haccp.entry.tank')} description={t('haccp.entry.tank_help')} value={tankId} onChange={(event) => setTankId(event.currentTarget.value)}
          data={[{ value: '', label: '—' }, ...tanks.map((tank) => ({ value: String(tank.id), label: `${tank.code} · ${tank.name}` }))]} data-test-subj="haccp-entry-tank" />
        {fields.map(input)}
        <NativeSelect label={t('haccp.entry.outcome')} required={register.outcome_required} value={outcome} onChange={(event) => setOutcome(event.currentTarget.value)}
          description={register.code === 'temperature' ? t('haccp.entry.outcome_from_thresholds') : undefined}
          error={submitted && outcomeMissing ? t('haccp.errors.outcome_required') : undefined}
          data={[{ value: '', label: '—' }, ...OUTCOMES.map((value) => ({ value, label: t(`haccp.outcomes.${value}`) }))]} data-test-subj="haccp-entry-outcome" />
        <TextInput label={t('haccp.entry.operator')} description={t('haccp.entry.operator_help')} maxLength={SHORT_MAX} value={operator}
          onChange={(event) => setOperator(event.currentTarget.value)} data-test-subj="haccp-entry-operator" />
        <Textarea label={t('haccp.entry.notes')} autosize minRows={3} maxLength={NOTES_MAX} value={notes} onChange={(event) => setNotes(event.currentTarget.value)}
          data-test-subj="haccp-entry-notes" />
        <FileInput label={t('haccp.entry.attachment')} description={t('haccp.entry.attachment_help')} placeholder={t('haccp.entry.attachment_prompt')}
          accept=".pdf,.png,.jpg,.jpeg,.csv,.txt,.xml,.zip,.p7m" clearable value={file} onChange={(next) => setFile(next ?? null)}
          fileInputProps={{ 'data-test-subj': 'haccp-entry-attachment' }} />
        <Text size="xs" c="dimmed">{t('haccp.entry.immutable')}</Text>
      </Stack>
    </FormPanel>
  )
}
