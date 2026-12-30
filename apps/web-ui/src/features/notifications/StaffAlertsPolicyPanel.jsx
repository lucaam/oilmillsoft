import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Center, Checkbox, Group, Loader, Paper, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconLock, IconRefresh } from '@tabler/icons-react'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { can } from '../../capabilities'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { ErrorAlert, notify } from '../../ui'

// The `notifications` section of the administrative rules: the minimum interval between two
// reminders, the consent they need, the general switch of the web push, the push of the office's
// events (only while the general switch is on) and the morning digest.
// Read by the STAFF (GET /admin-policy/notifications/), saved by the ADMINS (PATCH, only the
// changed fields); onSaved() after a save the server accepted. No undo: the audit
// (policy.changed) keeps the previous values.
const SWITCHES = Object.freeze([
  { field: 'reminder_requires_consent', subj: 'policy-notify-consent', key: 'consent' },
  { field: 'push_enabled', subj: 'policy-notify-push-enabled', key: 'push_enabled' },
  { field: 'push_staff_events', subj: 'policy-notify-push', key: 'push', requires: 'push_enabled' },
  { field: 'staff_digest_enabled', subj: 'policy-notify-digest', key: 'digest' },
])
const FIELDS = Object.freeze(['reminder_min_interval_days', ...SWITCHES.map((item) => item.field)])
const INTERVAL = Object.freeze({ min: 1, max: 365 })

const formOf = (data) => ({
  reminder_min_interval_days: String(data?.reminder_min_interval_days ?? ''),
  reminder_requires_consent: Boolean(data?.reminder_requires_consent),
  push_enabled: data?.push_enabled !== false, // on by default, as on the server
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
      <ErrorAlert error={loadError} data-test-subj="policy-notify-error">
        <Button mt="xs" variant="default" leftSection={<IconRefresh size={16} />} onClick={load} data-test-subj="policy-notify-retry">{t('staff_alerts.retry')}</Button>
      </ErrorAlert>
    )
  }
  if (!form) return <Center py="xl"><Loader data-test-subj="policy-notify-loading" /></Center>

  const original = formOf(saved)
  const dirty = FIELDS.some((field) => form[field] !== original[field])
  const intervalOk = intervalValid(form.reminder_min_interval_days)
  const set = (field, value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setErrors((previous) => ({ ...previous, [field]: undefined }))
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
    try {
      const data = await apiFetch('/admin-policy/notifications/', { method: 'PATCH', body })
      setSaved(data)
      setForm(formOf(data))
      setErrors({})
      notify.success(t('staff_alerts.saved'), null, { 'data-test-subj': 'policy-notify-saved' })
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
    <Paper withBorder p="lg" data-test-subj="policy-notify-panel">
      <form onSubmit={save} noValidate>
        <Stack gap="md">
          <div>
            <Title order={2} size="h4">{t('staff_alerts.policy_title')}</Title>
            <Text size="sm" c="dimmed">{t('staff_alerts.policy_description')}</Text>
          </div>
          {!canWrite && (
            <Group gap={6} c="dimmed" data-test-subj="policy-notify-read-only">
              <IconLock size={16} />
              <Text size="sm">{t('staff_alerts.read_only')}</Text>
            </Group>
          )}
          <TextInput
            type="number"
            min={INTERVAL.min}
            max={INTERVAL.max}
            step={1}
            label={t('staff_alerts.interval_label')}
            description={t('staff_alerts.interval_help')}
            rightSection={<Text size="xs" c="dimmed">{t('staff_alerts.interval_unit')}</Text>}
            rightSectionWidth={64}
            value={form.reminder_min_interval_days}
            onChange={(event) => set('reminder_min_interval_days', event.currentTarget.value)}
            error={intervalError || null}
            disabled={!canWrite}
            maw={360}
            data-test-subj="policy-notify-interval"
          />
          {SWITCHES.map(({ field, subj, key, requires }) => (
            <Checkbox
              key={field}
              label={t(`staff_alerts.${key}_label`)}
              description={t(`staff_alerts.${key}_help`)}
              error={errors[field] || null}
              checked={form[field]}
              onChange={(event) => set(field, event.currentTarget.checked)}
              disabled={!canWrite || (requires !== undefined && !form[requires])}
              data-test-subj={subj}
            />
          ))}
          <ErrorAlert error={saveError} data-test-subj="policy-notify-save-error" />
          <Group justify="space-between" align="center" wrap="wrap">
            <Text size="xs" c="dimmed" data-test-subj="policy-notify-updated">
              {saved?.updated_by_username
                ? t('staff_alerts.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username })
                : t('staff_alerts.never_updated')}
            </Text>
            {canWrite && (
              <OnlineOnly>
                <Button variant="filled" type="submit" loading={saving} disabled={!dirty || !intervalOk} data-test-subj="policy-notify-save">
                  {t('staff_alerts.save')}
                </Button>
              </OnlineOnly>
            )}
          </Group>
        </Stack>
      </form>
    </Paper>
  )
}
