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
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { CONFIRMATIONS, POLICY_FIELDS, PRIORITIES, errorText, loadPolicy, savePolicy } from './bookingApi'

// The `booking` section of the administrative rules (docs/specs/parere-ondata-h.md §0 H0-7, §3.2):
// the booking switched on or off (off by default: the public endpoints answer 404
// `booking_disabled`; it opens only once the privacy information is published, 400 on
// `booking_enabled` otherwise), the confirmation (`booking_confirmation`: verify_contact with an SMS
// or email channel, else manual; auto only by the owner's choice), the share of a slot left to
// bookings (`booking_capacity_ratio`, 0.80), the window (`booking_window_days`, 14), the notice
// (`booking_cutoff_hours`, 12), the customer's cancellation (`booking_cancel_cutoff_hours`, 6), the
// no-shows before a manual confirmation (`booking_no_show_limit`, 2), the queue priority
// (`booking_queue_priority`, none), the overbooking (`booking_overbooking_ratio`, 1.00) and the
// retention (`booking_retention_days`, 90) (`policy-booking-<field>`, `policy-booking-save`).
// Owner: WH-B.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/booking/ (STAFF, bookingApi.loadPolicy) and saves with PATCH
//   (can(user, 'booking.policy'), ADMINS, bookingApi.savePolicy) the changed fields only, with its
//   own loading, error and saved states (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-booking` of AdminPoliciesPage.

// [field, kind, { min, max, step }]
const NUMBERS = Object.freeze({
  booking_capacity_ratio: { min: 0.01, max: 1, step: 0.01, decimal: true },
  booking_overbooking_ratio: { min: 1, max: 2, step: 0.01, decimal: true },
  booking_window_days: { min: 1, max: 365, step: 1 },
  booking_cutoff_hours: { min: 0, max: 720, step: 1 },
  booking_cancel_cutoff_hours: { min: 0, max: 720, step: 1 },
  booking_no_show_limit: { min: 1, max: 50, step: 1 },
  booking_retention_days: { min: 1, max: 3650, step: 1 },
})
const SELECTS = Object.freeze({ booking_confirmation: CONFIRMATIONS, booking_queue_priority: PRIORITIES })

const asText = (value) => (value === null || value === undefined ? '' : String(value))

function draftOf(data) {
  return Object.fromEntries(POLICY_FIELDS.map((field) => [field, field === 'booking_enabled' ? Boolean(data[field]) : asText(data[field])]))
}

// the value the API takes: booleans, choices as text, integers as numbers, ratios as decimal strings
function apiValue(field, value) {
  if (field === 'booking_enabled' || SELECTS[field]) return value
  const text = String(value).trim().replace(',', '.')
  return NUMBERS[field].decimal ? text : Number(text)
}

function valid(field, value) {
  if (field === 'booking_enabled' || SELECTS[field]) return true
  const { min, max, decimal } = NUMBERS[field]
  const text = String(value).trim().replace(',', '.')
  if (!(decimal ? /^\d+(\.\d{1,2})?$/ : /^\d+$/).test(text)) return false
  const number = Number(text)
  return number >= min && number <= max
}

export default function BookingPolicyPanel({ user, onSaved }) {
  // the section is read by the STAFF (GET), written by the ADMINS
  if (!can(user, 'booking.manage')) return null
  return <Policy canWrite={can(user, 'booking.policy')} onSaved={onSaved} />
}

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [draft, setDraft] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await loadPolicy()
      if (!mounted.current) return
      setSaved(data)
      setDraft(draftOf(data))
    } catch (err) {
      if (mounted.current) setLoadError(errorText(err, 'booking.policy.load_failed'))
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="policy-booking-error">
        <EuiButton size="s" onClick={load} data-test-subj="policy-booking-retry">{t('booking.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!saved || !draft) return <EuiLoadingSpinner size="l" data-test-subj="policy-booking-loading" />

  const original = draftOf(saved)
  const changed = POLICY_FIELDS.filter((field) => String(draft[field]) !== String(original[field]))
  const invalid = POLICY_FIELDS.filter((field) => !valid(field, draft[field]))
  const set = (field, value) => {
    setDraft((previous) => ({ ...previous, [field]: value }))
    setJustSaved(false)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (!changed.length || invalid.length || !canWrite || offline.disabled) return
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    setJustSaved(false)
    try {
      const data = await savePolicy(Object.fromEntries(changed.map((field) => [field, apiValue(field, draft[field])])))
      if (!mounted.current) return
      setSaved(data)
      setDraft(draftOf(data))
      setJustSaved(true)
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldErrors(err.data?.errors ?? {})
      setSaveError(errorText(err, 'booking.policy.save_failed'))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const fieldError = (field) => fieldErrors[field] || (!valid(field, draft[field]) ? t('booking.policy.invalid_value') : undefined)
  const row = (field, control) => (
    <EuiFormRow key={field} label={t(`booking.policy.fields.${field}`)} helpText={t(`booking.policy.help.${field}`)}
      isInvalid={Boolean(fieldError(field))} error={fieldError(field)} fullWidth>
      {control}
    </EuiFormRow>
  )

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="policy-booking-panel">
      <EuiTitle size="s"><h2>{t('booking.policy.title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('booking.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {!canWrite && (
        <>
          <EuiCallOut size="s" iconType="lock" title={t('booking.policy.read_only')} data-test-subj="policy-booking-read-only" />
          <EuiSpacer size="m" />
        </>
      )}
      <EuiForm component="form" onSubmit={save}>
        {row('booking_enabled', (
          <EuiSwitch label={draft.booking_enabled ? t('booking.policy.enabled_on') : t('booking.policy.enabled_off')}
            checked={draft.booking_enabled} disabled={!canWrite} onChange={(event) => set('booking_enabled', event.target.checked)}
            data-test-subj="policy-booking-booking_enabled" />
        ))}
        {Object.entries(SELECTS).map(([field, choices]) => row(field, (
          <EuiSelect fullWidth value={draft[field]} disabled={!canWrite}
            options={choices.map((value) => ({ value, text: t(`booking.policy.choices.${field}.${value}`) }))}
            onChange={(event) => set(field, event.target.value)} data-test-subj={`policy-booking-${field}`} />
        )))}
        {Object.entries(NUMBERS).map(([field, { min, max, step }]) => row(field, (
          <EuiFieldNumber fullWidth min={min} max={max} step={step} value={draft[field]} disabled={!canWrite}
            isInvalid={Boolean(fieldError(field))} onChange={(event) => set(field, event.target.value)}
            data-test-subj={`policy-booking-${field}`} />
        )))}
        {justSaved && <><EuiSpacer size="m" /><EuiCallOut size="s" color="success" iconType="check" title={t('booking.policy.saved')} data-test-subj="policy-booking-saved" /></>}
        {saveError && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={saveError} data-test-subj="policy-booking-save-error" /></>}
        <EuiSpacer size="m" />
        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiText size="xs" color="subdued">
              {saved.updated_by_username
                ? t('booking.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username })
                : t('booking.policy.never_updated')}
            </EuiText>
          </EuiFlexItem>
          {canWrite && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton type="submit" fill isLoading={saving} isDisabled={!changed.length || invalid.length > 0}
                  data-test-subj="policy-booking-save">{t('booking.policy.save')}</EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiForm>
    </EuiPanel>
  )
}
