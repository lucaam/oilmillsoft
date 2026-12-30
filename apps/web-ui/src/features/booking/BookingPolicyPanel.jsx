import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Center, Checkbox, Group, Input, Loader, NativeSelect, Paper, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconLock, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError } from '../../lib/api'
import { apiDecimal, formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert, notify } from '../../ui'
import { CONFIRMATIONS, POLICY_FIELDS, PRIORITIES, errorText, loadPolicy, savePolicy } from './bookingApi'

// The `booking` section of the administrative rules: the booking on or off (it opens only once
// the privacy information is published), the confirmation, the share of a slot left to bookings,
// the window, the notice, the customer's cancellation, the no-shows before a manual confirmation,
// the queue priority, the overbooking and the retention. Read by the STAFF, saved by the ADMINS
// (only the changed fields); a refusal shows its errors per field. onSaved() after a save.

// the numeric fields with their bounds; `decimal` for the ratios
const NUMBERS = Object.freeze({
  booking_capacity_ratio: { min: 0.01, max: 1, decimal: true },
  booking_overbooking_ratio: { min: 1, max: 2, decimal: true },
  booking_window_days: { min: 1, max: 365 },
  booking_cutoff_hours: { min: 0, max: 720 },
  booking_cancel_cutoff_hours: { min: 0, max: 720 },
  booking_no_show_limit: { min: 1, max: 50 },
  booking_retention_days: { min: 1, max: 3650 },
})
const SELECTS = Object.freeze({ booking_confirmation: CONFIRMATIONS, booking_queue_priority: PRIORITIES })

const asText = (value) => (value === null || value === undefined ? '' : String(value))

function draftOf(data) {
  return Object.fromEntries(POLICY_FIELDS.map((field) => [field, field === 'booking_enabled' ? Boolean(data[field]) : asText(data[field])]))
}

// the value the API takes: booleans, choices as text, integers as numbers, ratios as decimal strings
function apiValue(field, value) {
  if (field === 'booking_enabled' || SELECTS[field]) return value
  const text = apiDecimal(value)
  return NUMBERS[field].decimal ? text : Number(text)
}

function valid(field, value) {
  if (field === 'booking_enabled' || SELECTS[field]) return true
  const { min, max, decimal } = NUMBERS[field]
  const text = apiDecimal(value)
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
      <ErrorAlert error={loadError} data-test-subj="policy-booking-error">
        <Button mt="xs" variant="default" leftSection={<IconRefresh size={16} />} onClick={load} data-test-subj="policy-booking-retry">{t('booking.retry')}</Button>
      </ErrorAlert>
    )
  }
  if (!saved || !draft) return <Center py="xl"><Loader data-test-subj="policy-booking-loading" /></Center>

  const original = draftOf(saved)
  const changed = POLICY_FIELDS.filter((field) => String(draft[field]) !== String(original[field]))
  const invalid = POLICY_FIELDS.filter((field) => !valid(field, draft[field]))
  const set = (field, value) => setDraft((previous) => ({ ...previous, [field]: value }))

  const save = async (event) => {
    event?.preventDefault?.()
    if (!changed.length || invalid.length || !canWrite || offline.disabled) return
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    try {
      const data = await savePolicy(Object.fromEntries(changed.map((field) => [field, apiValue(field, draft[field])])))
      if (!mounted.current) return
      setSaved(data)
      setDraft(draftOf(data))
      notify.success(t('booking.policy.saved'), null, { 'data-test-subj': 'policy-booking-saved' })
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldErrors(err.data?.errors ?? {})
      setSaveError(errorText(err, 'booking.policy.save_failed'))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const fieldError = (field) => fieldErrors[field] || (!valid(field, draft[field]) ? t('booking.policy.invalid_value') : undefined)
  const common = (field) => ({
    label: t(`booking.policy.fields.${field}`),
    description: t(`booking.policy.help.${field}`),
    error: fieldError(field),
    disabled: !canWrite,
    'data-test-subj': `policy-booking-${field}`,
  })

  return (
    <Paper withBorder p="lg" data-test-subj="policy-booking-panel">
      <form onSubmit={save} noValidate>
        <Stack gap="md">
          <div>
            <Title order={2} size="h4">{t('booking.policy.title')}</Title>
            <Text size="sm" c="dimmed">{t('booking.policy.description')}</Text>
          </div>
          {!canWrite && (
            <Group gap={6} c="dimmed" data-test-subj="policy-booking-read-only">
              <IconLock size={16} />
              <Text size="sm">{t('booking.policy.read_only')}</Text>
            </Group>
          )}
          <Input.Wrapper label={t('booking.policy.fields.booking_enabled')} description={t('booking.policy.help.booking_enabled')} error={fieldError('booking_enabled')}>
            <Checkbox
              mt="xs"
              label={draft.booking_enabled ? t('booking.policy.enabled_on') : t('booking.policy.enabled_off')}
              checked={draft.booking_enabled}
              disabled={!canWrite}
              onChange={(event) => set('booking_enabled', event.currentTarget.checked)}
              wrapperProps={{ 'data-test-subj': 'policy-booking-booking_enabled' }}
            />
          </Input.Wrapper>
          {Object.entries(SELECTS).map(([field, choices]) => (
            <NativeSelect
              key={field}
              {...common(field)}
              value={draft[field]}
              data={choices.map((value) => ({ value, label: t(`booking.policy.choices.${field}.${value}`) }))}
              onChange={(event) => set(field, event.currentTarget.value)}
            />
          ))}
          {Object.entries(NUMBERS).map(([field, { min, max, decimal }]) => (decimal ? (
            <DecimalInput key={field} {...common(field)} value={draft[field]} onChange={(value) => set(field, value)} />
          ) : (
            <TextInput key={field} {...common(field)} type="number" min={min} max={max} step={1} value={draft[field]} onChange={(event) => set(field, event.currentTarget.value)} />
          )))}
          <ErrorAlert error={saveError} data-test-subj="policy-booking-save-error" />
          <Group justify="space-between" align="center" wrap="wrap">
            <Text size="xs" c="dimmed">
              {saved.updated_by_username
                ? t('booking.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username })
                : t('booking.policy.never_updated')}
            </Text>
            {canWrite && (
              <OnlineOnly>
                <Button variant="filled" type="submit" loading={saving} disabled={!changed.length || invalid.length > 0} data-test-subj="policy-booking-save">{t('booking.policy.save')}</Button>
              </OnlineOnly>
            )}
          </Group>
        </Stack>
      </form>
    </Paper>
  )
}
