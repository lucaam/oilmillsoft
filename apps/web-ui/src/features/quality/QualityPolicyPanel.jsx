import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiCheckboxGroup,
  EuiDescribedFormGroup,
  EuiFieldNumber,
  EuiFieldText,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { POINTS, paths, qualityErrorText } from './qualityApi'

// The `quality` section of the administrative rules (docs/specs/parere-ondata-g.md §0 G0-3, §1.3
// "Politiche"): the analysis a classification requires (`classification_analysis_required`:
// block for extra vergine and vergine; `..._lampante`: confirm with a reason), a sample taken
// before a later load (`analysis_sample_after_last_load`), a sample of a partita for a tank with
// other loads (`analysis_representativeness`) and a chemical parameter missing
// (`analysis_parameters_required`: block or confirm), the age of an analysis that warns
// (`analysis_max_age_days`, empty: never), the checks of the laboratory's accreditation and of the
// panel's recognition (warn or confirm), the "a freddo" suggestion on the T0A/T0B drafts
// (`cold_flag_mode`), the points whose readings count (`cold_temperature_points`, checkboxes
// `policy-quality-cold-temperature-points-<point>`; none ticked: every reading), the retention of
// the documents, and the mill's "Dichiarazione a freddo"
// (presented on, reference, withdrawn on: DM 8077/2009 art. 8). `policy-quality-<field>`,
// `policy-quality-save`. Owner: WG-Q.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/quality/ (STAFF) and saves with PATCH (can(user, 'quality.policy'),
//   ADMINS; read-only otherwise), through lib/api.js, with its own loading, error and saved
//   states; 400 `invalid_policy` with `errors: {field: message}` shows each message on its field;
//   onSaved()  after a PATCH the server accepted.
// The PATCH sends only the fields that changed (the audit says what changed).
const SELECTS = Object.freeze({
  classification_analysis_required: ['block', 'confirm'],
  classification_analysis_required_lampante: ['block', 'confirm'],
  analysis_sample_after_last_load: ['block', 'confirm'],
  analysis_parameters_required: ['block', 'confirm'],
  analysis_representativeness: ['block', 'confirm'],
  lab_accreditation_check: ['warn', 'confirm'],
  panel_recognition_check: ['warn', 'confirm'],
  cold_flag_mode: ['suggest', 'off'],
})
const NUMBERS = Object.freeze(['analysis_max_age_days', 'quality_document_retention_years'])
const DATES = Object.freeze(['cold_declaration_submitted_on', 'cold_declaration_withdrawn_on'])
// the lists of codes (the points of the "a freddo" readings; empty: every reading)
const LISTS = Object.freeze({ cold_temperature_points: POINTS })
const FIELDS = Object.freeze([...Object.keys(SELECTS), ...NUMBERS, ...DATES, 'cold_declaration_ref'])
const SUBJ = (field) => `policy-quality-${field.replaceAll('_', '-')}`

// a list of codes in the order of its choices, without repetitions
const ordered = (field, values) => LISTS[field].filter((code) => (values ?? []).includes(code))

// the form's values from the policy: numbers and dates as text ('' for null), the lists as lists
const pick = (policy) => ({
  ...Object.fromEntries(FIELDS.map((field) => [field, policy?.[field] === null || policy?.[field] === undefined ? '' : String(policy[field])])),
  ...Object.fromEntries(Object.keys(LISTS).map((field) => [field, ordered(field, policy?.[field])])),
})

// what changed, as the PATCH takes it: integers, dates and texts ('' -> null where the field takes it),
// the lists in the order of their choices
export function policyChanges(policy, form) {
  if (!policy || !form) return {}
  const changes = {}
  for (const field of FIELDS) {
    const before = policy[field] === null || policy[field] === undefined ? '' : String(policy[field])
    if (form[field] === before) continue
    if (NUMBERS.includes(field)) changes[field] = form[field] === '' ? null : Number(form[field])
    else if (DATES.includes(field)) changes[field] = form[field] || null
    else changes[field] = form[field]
  }
  for (const field of Object.keys(LISTS)) {
    if (form[field] === undefined) continue
    const after = ordered(field, form[field])
    if (after.join(',') !== ordered(field, policy[field]).join(',')) changes[field] = after
  }
  return changes
}

const fieldError = (errors, field) => {
  const value = errors?.[field]
  if (!value) return null
  return Array.isArray(value) ? value.join(' ') : String(value)
}

export default function QualityPolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const editable = can(user, 'quality.policy')
  const [policy, setPolicy] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [saved, setSaved] = useState(false)
  const busyRef = useRef(false)
  const target = touch ? TOUCH_TARGET : undefined

  const load = useCallback(async (signal) => {
    setLoadError(null)
    try {
      const data = await apiFetch(paths.policy, { signal })
      setPolicy(data)
      setForm(pick(data))
    } catch (failure) {
      if (failure?.name === 'AbortError') return
      setLoadError(qualityErrorText(failure, 'quality.policy.load_failed'))
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  const set = (field) => (value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setFieldErrors((previous) => ({ ...previous, [field]: null }))
    setSaved(false)
    setSaveError(null)
  }

  const changes = policyChanges(policy, form)
  const dirty = Object.keys(changes).length > 0

  const save = async (event) => {
    event?.preventDefault?.()
    if (busyRef.current || !editable || !dirty) return
    busyRef.current = true
    setBusy(true)
    setSaveError(null)
    setFieldErrors({})
    try {
      const data = await apiFetch(paths.policy, { method: 'PATCH', body: changes })
      setPolicy(data)
      setForm(pick(data))
      setSaved(true)
      onSaved?.()
    } catch (failure) {
      const errors = failure?.data?.errors
      if (failure?.code === 'invalid_policy' && errors && typeof errors === 'object') setFieldErrors(errors)
      setSaveError(qualityErrorText(failure, 'quality.policy.save_failed'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const disabled = !editable || busy
  const row = (field, control) => (
    <EuiFormRow key={field} label={t(`quality.policy.fields.${field}`)} helpText={t(`quality.policy.help.${field}`)} fullWidth
      isInvalid={Boolean(fieldError(fieldErrors, field))} error={fieldError(fieldErrors, field) ?? undefined}>
      {control}
    </EuiFormRow>
  )
  const select = (field) => row(field, (
    <EuiSelect fullWidth value={form[field]} onChange={(event) => set(field)(event.target.value)} disabled={disabled}
      options={SELECTS[field].map((value) => ({ value, text: t(`quality.policy.values.${value}`) }))} data-test-subj={SUBJ(field)} />
  ))
  const number = (field, min, max) => row(field, (
    <EuiFieldNumber fullWidth min={min} max={max} step={1} value={form[field]} onChange={(event) => set(field)(event.target.value)}
      disabled={disabled} data-test-subj={SUBJ(field)} />
  ))
  const day = (field) => row(field, (
    <EuiFieldText fullWidth type="date" max={millToday()} value={form[field]} onChange={(event) => set(field)(event.target.value)}
      disabled={disabled} data-test-subj={SUBJ(field)} />
  ))
  // a list of codes: none ticked is every one (the help says it)
  const list = (field, labelKey) => row(field, (
    <EuiCheckboxGroup disabled={disabled} data-test-subj={SUBJ(field)}
      options={LISTS[field].map((code) => ({ id: `${SUBJ(field)}-${code}`, label: t(`${labelKey}.${code}`), 'data-test-subj': `${SUBJ(field)}-${code.replaceAll('_', '-')}` }))}
      idToSelectedMap={Object.fromEntries(LISTS[field].map((code) => [`${SUBJ(field)}-${code}`, form[field].includes(code)]))}
      onChange={(id) => {
        const code = id.slice(SUBJ(field).length + 1)
        set(field)(form[field].includes(code) ? form[field].filter((item) => item !== code) : ordered(field, [...form[field], code]))
      }} />
  ))

  return (
    <EuiPanel hasBorder data-test-subj="policy-quality">
      <EuiTitle size="s"><h2>{t('quality.policy.title')}</h2></EuiTitle>
      <EuiSpacer size="xs" />
      <EuiText size="s" color="subdued"><p>{t('quality.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {loadError && (
        <EuiCallOut color="danger" iconType="error" size="s" title={loadError} data-test-subj="policy-quality-error">
          <EuiButton size="s" color="danger" iconType="refresh" onClick={() => load()} css={target} data-test-subj="policy-quality-retry">{t('quality.retry')}</EuiButton>
        </EuiCallOut>
      )}
      {!form && !loadError && <EuiSkeletonText lines={4} data-test-subj="policy-quality-loading" />}
      {form && (
        <EuiForm component="form" onSubmit={save} noValidate>
          {!editable && (
            <>
              <EuiCallOut size="s" iconType="lock" title={t('quality.policy.read_only')} data-test-subj="policy-quality-readonly" />
              <EuiSpacer size="m" />
            </>
          )}
          <EuiDescribedFormGroup fullWidth title={<h3>{t('quality.policy.analysis_title')}</h3>} description={t('quality.policy.analysis_help')}>
            {select('classification_analysis_required')}
            {select('classification_analysis_required_lampante')}
            {select('analysis_sample_after_last_load')}
            {select('analysis_representativeness')}
            {select('analysis_parameters_required')}
            {number('analysis_max_age_days', 1, 730)}
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('quality.policy.checks_title')}</h3>} description={t('quality.policy.checks_help')}>
            {select('lab_accreditation_check')}
            {select('panel_recognition_check')}
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('quality.policy.cold_title')}</h3>} description={t('quality.policy.cold_help')}>
            {select('cold_flag_mode')}
            {list('cold_temperature_points', 'quality.points')}
            {day('cold_declaration_submitted_on')}
            {row('cold_declaration_ref', (
              <EuiFieldText fullWidth maxLength={60} value={form.cold_declaration_ref} onChange={(event) => set('cold_declaration_ref')(event.target.value)}
                disabled={disabled} data-test-subj={SUBJ('cold_declaration_ref')} />
            ))}
            {day('cold_declaration_withdrawn_on')}
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('quality.policy.retention_title')}</h3>} description={t('quality.policy.retention_help')}>
            {number('quality_document_retention_years', 1, 30)}
          </EuiDescribedFormGroup>
          {saveError && (
            <>
              <EuiCallOut color="danger" iconType="error" size="s" title={saveError} data-test-subj="policy-quality-save-error" />
              <EuiSpacer size="s" />
            </>
          )}
          {saved && (
            <>
              <EuiCallOut color="success" iconType="check" size="s" title={t('quality.policy.saved')} data-test-subj="policy-quality-saved" />
              <EuiSpacer size="s" />
            </>
          )}
          {policy?.updated_at && (
            <EuiText size="xs" color="subdued" data-test-subj="policy-quality-updated">
              <p>{t('quality.policy.updated', { date: formatDateTime(policy.updated_at), user: policy.updated_by_username || '—' })}</p>
            </EuiText>
          )}
          {editable && (
            <>
              <EuiSpacer size="m" />
              <EuiButton type="submit" fill isLoading={busy} isDisabled={!dirty || offline.disabled} css={target} data-test-subj="policy-quality-save">
                {t('quality.policy.save')}
              </EuiButton>
              {offline.reason && <EuiText size="xs" color="subdued"><p>{offline.reason}</p></EuiText>}
            </>
          )}
        </EuiForm>
      )}
    </EuiPanel>
  )
}
