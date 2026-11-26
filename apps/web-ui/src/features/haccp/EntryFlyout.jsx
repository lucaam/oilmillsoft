import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldNumber,
  EuiFieldText,
  EuiFilePicker,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { apiFetch } from '../../lib/api'
import { millTimeNow, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ENTRIES_PATH, OUTCOMES, errorText, fieldErrors, formBody, instantOf, isFuture, loadTanks, parseCelsius } from './haccpApi'

const NOTES_MAX = 2000
const SHORT_MAX = 120

// A new entry of `register` (haccp.write): the day and time of the mill (never in the future:
// `future_date`), the area or equipment (required where the register says so), a tank, the values
// of the register's own `fields` (`haccp-entry-field-<name>`: texts, numbers, choices, dates, a lot
// code; the temperature with one decimal), the outcome (`haccp-entry-outcome`, required where the
// opinion lists an "esito"; the storage room's is computed from the thresholds when left empty),
// the operator, the notes and an attachment (`haccp-entry-attachment`, sent as multipart to the
// protected archive). The server's errors per field land on their rows (`invalid_values`).
// Props: { register, onClose, onSaved(entry with warnings and nc_proposal) }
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

  const save = async (event) => {
    event?.preventDefault?.()
    setSubmitted(true)
    if (!valid || busy) return
    const cleaned = {}
    for (const field of fields) {
      const value = String(values[field.name] ?? '').trim()
      if (!value) continue
      if (field.type === 'integer') cleaned[field.name] = Number(value)
      else if (field.type === 'decimal') cleaned[field.name] = value.replace(',', '.')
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
    const value = values[field.name] ?? ''
    const common = { fullWidth: true, value, isInvalid: Boolean(fieldError(field.name)), 'data-test-subj': `haccp-entry-field-${field.name}` }
    if (field.type === 'choice') {
      return (
        <EuiSelect {...common} hasNoInitialSelection={!value} onChange={(event) => setValue(field.name)(event.target.value)}
          options={[{ value: '', text: '—' }, ...field.choices.map((choice) => ({ value: choice, text: t(`haccp.choices.${field.name}.${choice}`) }))]} />
      )
    }
    if (field.type === 'integer') {
      return <EuiFieldNumber {...common} min={field.min} max={field.max} step={1} onChange={(event) => setValue(field.name)(event.target.value)} />
    }
    if (field.type === 'date') return <EuiFieldText {...common} type="date" onChange={(event) => setValue(field.name)(event.target.value)} />
    return (
      <EuiFieldText {...common} maxLength={field.max_length} inputMode={field.type === 'decimal' ? 'decimal' : undefined}
        append={field.name === 'celsius' ? '°C' : undefined} onChange={(event) => setValue(field.name)(event.target.value)} />
    )
  }

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="haccp-entry-title" data-test-subj="haccp-entry-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="haccp-entry-title">{t('haccp.entry.title', { register: register.name })}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id="haccp-entry-form" onSubmit={save} noValidate>
          <EuiFlexGroup gutterSize="m">
            <EuiFlexItem>
              <EuiFormRow label={t('haccp.entry.date')} isInvalid={submitted && (future || dateMissing)}
                error={submitted && future ? t('haccp.errors.future_date') : submitted && dateMissing ? t('haccp.entry.required') : undefined}>
                <EuiFieldText type="date" max={millToday()} value={day} onChange={(event) => setDay(event.target.value)} data-test-subj="haccp-entry-date" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('haccp.entry.time')}>
                <EuiFieldText type="time" value={clock} onChange={(event) => setClock(event.target.value)} data-test-subj="haccp-entry-time" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiFormRow fullWidth label={t(`haccp.area.${register.code}`, { defaultValue: t('haccp.area.default') })}
            isInvalid={submitted && areaMissing} error={submitted && areaMissing ? t('haccp.entry.required') : undefined}>
            <EuiFieldText fullWidth maxLength={SHORT_MAX} value={area} onChange={(event) => setArea(event.target.value)} data-test-subj="haccp-entry-area" />
          </EuiFormRow>
          <EuiFormRow fullWidth label={t('haccp.entry.tank')} helpText={t('haccp.entry.tank_help')}>
            <EuiSelect fullWidth value={tankId} onChange={(event) => setTankId(event.target.value)} data-test-subj="haccp-entry-tank"
              options={[{ value: '', text: '—' }, ...tanks.map((tank) => ({ value: String(tank.id), text: `${tank.code} · ${tank.name}` }))]} />
          </EuiFormRow>
          {fields.map((field) => (
            <EuiFormRow key={field.name} fullWidth label={`${t(`haccp.fields.${field.name}`)}${field.required ? ' *' : ''}`}
              helpText={t(`haccp.field_help.${field.name}`, { defaultValue: '' }) || undefined}
              isInvalid={Boolean(fieldError(field.name))} error={fieldError(field.name)}>
              {input(field)}
            </EuiFormRow>
          ))}
          <EuiFormRow fullWidth label={`${t('haccp.entry.outcome')}${register.outcome_required ? ' *' : ''}`}
            helpText={register.code === 'temperature' ? t('haccp.entry.outcome_from_thresholds') : undefined}
            isInvalid={submitted && outcomeMissing} error={submitted && outcomeMissing ? t('haccp.errors.outcome_required') : undefined}>
            <EuiSelect fullWidth value={outcome} onChange={(event) => setOutcome(event.target.value)} data-test-subj="haccp-entry-outcome"
              options={[{ value: '', text: '—' }, ...OUTCOMES.map((value) => ({ value, text: t(`haccp.outcomes.${value}`) }))]} />
          </EuiFormRow>
          <EuiFormRow fullWidth label={t('haccp.entry.operator')} helpText={t('haccp.entry.operator_help')}>
            <EuiFieldText fullWidth maxLength={SHORT_MAX} value={operator} onChange={(event) => setOperator(event.target.value)} data-test-subj="haccp-entry-operator" />
          </EuiFormRow>
          <EuiFormRow fullWidth label={t('haccp.entry.notes')}>
            <EuiTextArea fullWidth rows={3} maxLength={NOTES_MAX} value={notes} onChange={(event) => setNotes(event.target.value)} data-test-subj="haccp-entry-notes" />
          </EuiFormRow>
          <EuiFormRow fullWidth label={t('haccp.entry.attachment')} helpText={t('haccp.entry.attachment_help')}>
            <EuiFilePicker fullWidth accept=".pdf,.png,.jpg,.jpeg,.csv,.txt,.xml,.zip,.p7m" initialPromptText={t('haccp.entry.attachment_prompt')}
              onChange={(files) => setFile(files?.[0] ?? null)} data-test-subj="haccp-entry-attachment" />
          </EuiFormRow>
        </EuiForm>
        {error && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="haccp-entry-error" />
          </>
        )}
        <EuiSpacer size="s" />
        <EuiText size="xs" color="subdued"><p>{t('haccp.entry.immutable')}</p></EuiText>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={busy} data-test-subj="haccp-entry-cancel">{t('haccp.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="haccp-entry-form" fill isLoading={busy} data-test-subj="haccp-entry-save">{t('haccp.entry.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
