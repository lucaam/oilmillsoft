import { useTranslation } from 'react-i18next'
import {
  EuiDescriptionList,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGrid,
  EuiFlexItem,
  EuiFormRow,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { formatNumber, millToday } from '../../lib/format'
import { DOP_FIELDS, DOP_FIELD_NAMES, parseDecimalInput } from './sianApi'

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const YEAR = /^\d{4}$/

// The DOP/IGP fields of a line in the form: '' for what the line does not have.
export function dopFormOf(line) {
  const dop = line?.dop ?? {}
  return Object.fromEntries(DOP_FIELD_NAMES.map((name) => [name, dop[name] === null || dop[name] === undefined ? '' : String(dop[name])]))
}

// The value of a DOP/IGP field in the PATCH (top-level, by its name): null clears a date, a time,
// the vintage or the capacity; the texts are trimmed ('' clears them).
export function dopValue(name, value) {
  const field = DOP_FIELDS.find((item) => item.name === name)
  const text = String(value ?? '').trim()
  if (field?.type === 'text') return text
  if (text === '') return null
  if (field?.type === 'year') return YEAR.test(text) ? Number(text) : text
  if (field?.type === 'liters') return parseDecimalInput(text, 3) ?? text
  return text
}

// The first DOP/IGP field of the form that is not valid (the server says so too, 400
// invalid_value {field}): a time HH:MM, a year, litres with 3 decimals at most.
export function invalidDopField(form, names = DOP_FIELD_NAMES) {
  for (const name of names) {
    const field = DOP_FIELDS.find((item) => item.name === name)
    const text = String(form?.[name] ?? '').trim()
    if (!field || text === '') continue
    if (field.type === 'time' && !TIME.test(text)) return name
    if (field.type === 'year' && !YEAR.test(text)) return name
    if (field.type === 'liters' && parseDecimalInput(text, 3) === undefined) return name
    if (field.type === 'text' && text.length > field.max) return name
  }
  return null
}

const shown = (field, value) => {
  if (value === null || value === undefined || value === '') return '—'
  if (field.type === 'liters') return `${formatNumber(value, { minimumFractionDigits: 3, maximumFractionDigits: 3 })} L`
  return String(value)
}

// The DOP/IGP section of a SIAN line's flyout (`sian-op-dop`; guida v6 §11.2 pp. 105-106; fix
// round A3): harvest and milling day and time, vintage, collar series, package capacity and
// certificate. Read-only (`sian-op-dop-values`) unless the draft lists them in editable_fields:
// then one input each (`sian-op-dop-<field>`), saved with the flyout's PATCH and its reason.
// Props: { line, form, editable (Set), set(field)(value), errorOn, error }
export default function SianDopSection({ line, form, editable, set, errorOn, error }) {
  const { t } = useTranslation()
  const editing = DOP_FIELD_NAMES.filter((name) => editable.has(name))
  const values = line?.dop ?? {}
  const any = DOP_FIELD_NAMES.some((name) => values[name] !== null && values[name] !== undefined && values[name] !== '')
  if (!line?.certification && !any && editing.length === 0) return null
  const today = millToday()
  const label = (name) => t(`sian.fields.dop.${name}`)

  const control = (field) => {
    const common = {
      fullWidth: true,
      value: form?.[field.name] ?? '',
      isInvalid: errorOn === field.name,
      onChange: (event) => set(field.name)(event.target.value),
      'data-test-subj': `sian-op-dop-${field.name}`,
    }
    if (field.type === 'date') return <EuiFieldText {...common} type="date" max={today} />
    if (field.type === 'time') return <EuiFieldText {...common} type="time" step={60} placeholder="HH:MM" />
    if (field.type === 'year') return <EuiFieldNumber {...common} min={2000} max={Number(today.slice(0, 4)) + 1} step={1} />
    if (field.type === 'liters') return <EuiFieldText {...common} inputMode="decimal" placeholder="0,750" append="L" />
    return <EuiFieldText {...common} maxLength={field.max} />
  }

  return (
    <div data-test-subj="sian-op-dop">
      <EuiSpacer size="m" />
      <EuiTitle size="xxs"><h4>{t('sian.flyout.dop_title', { certification: (line?.certification || 'DOP/IGP').toUpperCase() })}</h4></EuiTitle>
      <EuiText size="xs" color="subdued"><p>{t('sian.flyout.dop_help')}</p></EuiText>
      <EuiSpacer size="s" />
      {editing.length > 0 && form ? (
        <EuiFlexGrid columns={2} gutterSize="s">
          {DOP_FIELDS.filter((field) => editable.has(field.name)).map((field) => (
            <EuiFlexItem key={field.name}>
              <EuiFormRow fullWidth label={label(field.name)} isInvalid={errorOn === field.name} error={errorOn === field.name ? error : undefined}
                helpText={field.type === 'time' ? t('sian.flyout.dop_time_help') : field.type === 'liters' ? t('sian.flyout.dop_liters_help') : undefined}>
                {control(field)}
              </EuiFormRow>
            </EuiFlexItem>
          ))}
        </EuiFlexGrid>
      ) : (
        <EuiDescriptionList compressed type="responsiveColumn" data-test-subj="sian-op-dop-values"
          listItems={DOP_FIELDS.map((field) => ({ title: label(field.name), description: shown(field, values[field.name]) }))} />
      )}
    </div>
  )
}
