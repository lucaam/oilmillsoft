import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiFieldNumber,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiLoadingSpinner,
  EuiPanel,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { can } from '../../capabilities'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'

// The `notifications` section of the administrative rules (docs/specs/amministrazione-sian-
// pacchetti.md §1.3, §7.2, §7.5): minimum interval between reminders, consent required, push of
// the staff events, daily digest (`policy-notify-interval`, `policy-notify-consent`,
// `policy-notify-push`, `policy-notify-digest`, `policy-notify-save`). Owner: WP-NOT.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/notifications/ (STAFF) and saves with PATCH (ADMINS), through
//   lib/api.js, with its own loading, error and saved states;
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-notifications` of AdminPoliciesPage. No undo: the
// audit (policy.changed) keeps the previous values.
const SWITCHES = Object.freeze([
  { field: 'reminder_requires_consent', subj: 'policy-notify-consent', key: 'consent' },
  { field: 'push_staff_events', subj: 'policy-notify-push', key: 'push' },
  { field: 'staff_digest_enabled', subj: 'policy-notify-digest', key: 'digest' },
])
const FIELDS = Object.freeze(['reminder_min_interval_days', ...SWITCHES.map((item) => item.field)])
const INTERVAL = Object.freeze({ min: 1, max: 365 })

const formOf = (data) => ({
  reminder_min_interval_days: String(data?.reminder_min_interval_days ?? ''),
  reminder_requires_consent: Boolean(data?.reminder_requires_consent),
  push_staff_events: Boolean(data?.push_staff_events),
  staff_digest_enabled: Boolean(data?.staff_digest_enabled),
})

function intervalValid(text) {
  if (!/^\d+$/.test(String(text ?? '').trim())) return false
  const value = Number(text)
  return value >= INTERVAL.min && value <= INTERVAL.max
}

export default function StaffAlertsPolicyPanel({ user, onSaved }) {
  if (!can(user, 'staff_alerts.read')) return null
  return <Policy canWrite={can(user, 'notifications.policy')} onSaved={onSaved} />
}

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [justSaved, setJustSaved] = useState(false)
  const [saved, setSaved] = useState(null) // the policy as the server has it
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState({})
  const [saveError, setSaveError] = useState('')
  const mounted = useRef(true)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await apiFetch('/admin-policy/notifications/')
      if (!mounted.current) return
      setSaved(data)
      setForm(formOf(data))
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('staff_alerts.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !form) {
    return (
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="policy-notify-error">
        <EuiButton size="s" onClick={load} data-test-subj="policy-notify-retry">{t('staff_alerts.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!form) return <EuiLoadingSpinner size="l" data-test-subj="policy-notify-loading" />

  const original = formOf(saved)
  const dirty = FIELDS.some((field) => form[field] !== original[field])
  const intervalOk = intervalValid(form.reminder_min_interval_days)
  const set = (field, value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setErrors((previous) => ({ ...previous, [field]: undefined }))
    setJustSaved(false)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    // a policy is never saved offline (the button is disabled; Enter in a field submits too)
    if (!dirty || !intervalOk || !canWrite || offline.disabled) return
    const body = {}
    for (const field of FIELDS) {
      if (form[field] === original[field]) continue
      body[field] = field === 'reminder_min_interval_days' ? Number(form[field]) : form[field]
    }
    setSaving(true)
    setSaveError('')
    setJustSaved(false)
    try {
      const data = await apiFetch('/admin-policy/notifications/', { method: 'PATCH', body })
      setSaved(data)
      setForm(formOf(data))
      setErrors({})
      setJustSaved(true)
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy' && err.data?.errors) setErrors(err.data.errors)
      setSaveError(describeError(err, t('staff_alerts.save_failed')))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const intervalError = errors.reminder_min_interval_days || (!intervalOk ? t('staff_alerts.interval_invalid', INTERVAL) : '')
  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="policy-notify-panel">
      <EuiTitle size="s"><h2>{t('staff_alerts.policy_title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('staff_alerts.policy_description')}</p></EuiText>
      <EuiSpacer size="m" />
      {!canWrite && (
        <>
          <EuiCallOut size="s" iconType="lock" title={t('staff_alerts.read_only')} data-test-subj="policy-notify-read-only" />
          <EuiSpacer size="m" />
        </>
      )}
      <EuiForm component="form" onSubmit={save}>
        <EuiFormRow
          label={t('staff_alerts.interval_label')}
          helpText={t('staff_alerts.interval_help')}
          isInvalid={Boolean(intervalError)}
          error={intervalError}
        >
          <EuiFieldNumber
            min={INTERVAL.min}
            max={INTERVAL.max}
            step={1}
            append={t('staff_alerts.interval_unit')}
            value={form.reminder_min_interval_days}
            onChange={(event) => set('reminder_min_interval_days', event.target.value)}
            isInvalid={Boolean(intervalError)}
            disabled={!canWrite}
            data-test-subj="policy-notify-interval"
          />
        </EuiFormRow>
        {SWITCHES.map(({ field, subj, key }) => (
          <EuiFormRow key={field} helpText={t(`staff_alerts.${key}_help`)} isInvalid={Boolean(errors[field])} error={errors[field]}>
            <EuiSwitch
              label={t(`staff_alerts.${key}_label`)}
              checked={form[field]}
              onChange={(event) => set(field, event.target.checked)}
              disabled={!canWrite}
              data-test-subj={subj}
            />
          </EuiFormRow>
        ))}
        {justSaved && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut size="s" color="success" iconType="check" title={t('staff_alerts.saved')} data-test-subj="policy-notify-saved" />
          </>
        )}
        {saveError && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut color="danger" iconType="error" title={saveError} data-test-subj="policy-notify-save-error" />
          </>
        )}
        <EuiSpacer size="m" />
        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiText size="xs" color="subdued" data-test-subj="policy-notify-updated">
              {saved?.updated_by_username
                ? t('staff_alerts.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username })
                : t('staff_alerts.never_updated')}
            </EuiText>
          </EuiFlexItem>
          {canWrite && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton type="submit" fill isLoading={saving} isDisabled={!dirty || !intervalOk} data-test-subj="policy-notify-save">
                  {t('staff_alerts.save')}
                </EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiForm>
    </EuiPanel>
  )
}
