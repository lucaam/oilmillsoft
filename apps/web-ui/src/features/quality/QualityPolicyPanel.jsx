import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Group, List, NativeSelect, Paper, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconLock, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { DateField, ErrorAlert, notify } from '../../ui'
import { POINTS, paths, qualityErrorText } from './qualityApi'

// The `quality` section of the administrative rules: the analysis a classification requires
// (block or confirm with a reason), a sample taken before a later load, a sample of a partita for
// a tank with other loads, a chemical parameter missing, the age of an analysis that warns
// (empty: never), the checks of the laboratory's accreditation and of the panel's recognition,
// the "a freddo" suggestion on the T0A/T0B drafts, the points whose readings count (none ticked:
// every reading), the retention of the documents and the mill's "Dichiarazione a freddo"
// (presented on, reference, withdrawn on: DM 8077/2009 art. 8).
// Read by GET /admin-policy/quality/ (STAFF), saved with a PATCH of the fields that changed by
// can(user, 'quality.policy') (ADMINS); read-only otherwise. 400 `invalid_policy` with
// `errors: {field: message}` shows each message on its field. onSaved() after a saved PATCH.
// The ADMINS also see what is past the retention years (GET /quality/retention/), read again after
// every save.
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

function Section({ title, description, children }) {
  return (
    <Stack gap="xs">
      <Title order={3} size="h5">{title}</Title>
      {description && <Text size="sm" c="dimmed">{description}</Text>}
      {children}
    </Stack>
  )
}

export default function QualityPolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const editable = can(user, 'quality.policy')
  const [policy, setPolicy] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [reportKey, setReportKey] = useState(0)
  const busyRef = useRef(false)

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
      notify.success(t('quality.policy.saved'), null, { 'data-test-subj': 'policy-quality-saved' })
      setReportKey((value) => value + 1)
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
  const field = (name) => ({
    label: t(`quality.policy.fields.${name}`),
    description: t(`quality.policy.help.${name}`),
    error: fieldError(fieldErrors, name),
    disabled,
    'data-test-subj': SUBJ(name),
  })
  const select = (name) => (
    <NativeSelect key={name} {...field(name)} value={form[name]} onChange={(event) => set(name)(event.currentTarget.value)}
      data={SELECTS[name].map((value) => ({ value, label: t(`quality.policy.values.${value}`) }))} />
  )
  const number = (name, min, max) => (
    <TextInput key={name} {...field(name)} type="number" min={min} max={max} step={1} value={form[name]} onChange={(event) => set(name)(event.currentTarget.value)} />
  )
  const day = (name) => <DateField key={name} {...field(name)} max={millToday()} value={form[name]} onChange={set(name)} />
  // a list of codes: none ticked is every one (the help says it)
  const list = (name, labelKey) => {
    const { disabled: off, ...props } = field(name)
    return (
      <Checkbox.Group key={name} {...props} value={form[name]} onChange={(values) => set(name)(ordered(name, values))}>
        <Stack gap={6} mt={4}>
          {LISTS[name].map((code) => (
            <Checkbox key={code} value={code} label={t(`${labelKey}.${code}`)} disabled={off} data-test-subj={`${SUBJ(name)}-${code.replaceAll('_', '-')}`} />
          ))}
        </Stack>
      </Checkbox.Group>
    )
  }

  return (
    <Stack gap="lg">
      <Paper withBorder p="lg" data-test-subj="policy-quality">
        <Stack gap="md">
          <div>
            <Title order={2} size="h4">{t('quality.policy.title')}</Title>
            <Text size="sm" c="dimmed">{t('quality.policy.description')}</Text>
          </div>
          {loadError && (
            <ErrorAlert error={loadError} data-test-subj="policy-quality-error">
              <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={() => load()} data-test-subj="policy-quality-retry">
                {t('quality.retry')}
              </Button>
            </ErrorAlert>
          )}
          {!form && !loadError && <Skeleton height={160} data-test-subj="policy-quality-loading" />}
          {form && (
            <form onSubmit={save} noValidate>
              <Stack gap="lg">
                {!editable && (
                  <Group gap="xs" data-test-subj="policy-quality-readonly">
                    <IconLock size={16} aria-hidden />
                    <Text size="sm">{t('quality.policy.read_only')}</Text>
                  </Group>
                )}
                <Section title={t('quality.policy.analysis_title')} description={t('quality.policy.analysis_help')}>
                  {select('classification_analysis_required')}
                  {select('classification_analysis_required_lampante')}
                  {select('analysis_sample_after_last_load')}
                  {select('analysis_representativeness')}
                  {select('analysis_parameters_required')}
                  {number('analysis_max_age_days', 1, 730)}
                </Section>
                <Section title={t('quality.policy.checks_title')} description={t('quality.policy.checks_help')}>
                  {select('lab_accreditation_check')}
                  {select('panel_recognition_check')}
                </Section>
                <Section title={t('quality.policy.cold_title')} description={t('quality.policy.cold_help')}>
                  {select('cold_flag_mode')}
                  {list('cold_temperature_points', 'quality.points')}
                  {day('cold_declaration_submitted_on')}
                  <TextInput {...field('cold_declaration_ref')} maxLength={60} value={form.cold_declaration_ref}
                    onChange={(event) => set('cold_declaration_ref')(event.currentTarget.value)} />
                  {day('cold_declaration_withdrawn_on')}
                </Section>
                <Section title={t('quality.policy.retention_title')} description={t('quality.policy.retention_help')}>
                  {number('quality_document_retention_years', 1, 30)}
                </Section>
                <ErrorAlert error={saveError} data-test-subj="policy-quality-save-error" />
                {policy?.updated_at && (
                  <Text size="xs" c="dimmed" data-test-subj="policy-quality-updated">
                    {policy.updated_by_username ? t('quality.policy.updated', { date: formatDateTime(policy.updated_at), user: policy.updated_by_username }) : t('quality.policy.updated_no_author', { date: formatDateTime(policy.updated_at) })}
                  </Text>
                )}
                {editable && (
                  <Stack gap={4} align="flex-start">
                    <Button type="submit" loading={busy} disabled={!dirty || offline.disabled} data-test-subj="policy-quality-save">
                      {t('quality.policy.save')}
                    </Button>
                    {offline.reason && <Text size="xs" c="dimmed">{offline.reason}</Text>}
                  </Stack>
                )}
              </Stack>
            </form>
          )}
        </Stack>
      </Paper>
      {editable && <Retention reloadKey={reportKey} />}
    </Stack>
  )
}

// Counts only: the server never deletes a quality document by itself (`automatic_purge`)
function Retention({ reloadKey }) {
  const { t } = useTranslation()
  const [report, setReport] = useState(null)
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setError(null)
    apiFetch(paths.retention, { signal: controller.signal }).then(setReport).catch((failure) => {
      if (failure?.name !== 'AbortError') setError(qualityErrorText(failure, 'quality.policy.retention_failed'))
    })
    return () => controller.abort()
  }, [reloadKey, attempt])

  const none = report && !report.samples && !report.analyses && !report.certificates
  return (
    <Paper withBorder p="lg" data-test-subj="policy-quality-retention">
      <Stack gap="md">
        <div>
          <Title order={2} size="h4">{t('quality.policy.retention_report_title')}</Title>
          <Text size="sm" c="dimmed">{t('quality.policy.retention_report_help')}</Text>
        </div>
        <ErrorAlert error={error} onRetry={() => setAttempt((value) => value + 1)} data-test-subj="policy-quality-retention-error" />
        {!report && !error && <Skeleton height={60} data-test-subj="policy-quality-retention-loading" />}
        {report && !error && (
          <Stack gap="xs">
            <Text size="sm" data-test-subj="policy-quality-retention-cutoff">
              {t('quality.policy.retention_cutoff', { count: report.retention_years, date: formatDateTime(`${report.cutoff}T12:00:00`, { dateStyle: 'short' }) })}
            </Text>
            {none ? (
              <Text size="sm" c="dimmed" data-test-subj="policy-quality-retention-none">{t('quality.policy.retention_none')}</Text>
            ) : (
              <List size="sm" data-test-subj="policy-quality-retention-counts">
                <List.Item>{t('quality.policy.retention_samples', { count: report.samples })}</List.Item>
                <List.Item>{t('quality.policy.retention_analyses', { count: report.analyses })}</List.Item>
                <List.Item>{t('quality.policy.retention_certificates', { count: report.certificates })}</List.Item>
              </List>
            )}
            {!report.automatic_purge && <Text size="xs" c="dimmed">{t('quality.policy.retention_no_purge')}</Text>}
          </Stack>
        )}
      </Stack>
    </Paper>
  )
}
