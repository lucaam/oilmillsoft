import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Group, Loader, NativeSelect, Paper, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconLock } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { ErrorAlert, notify } from '../../ui'
import { POLICY_CHOICES, POLICY_FIELDS, errorText, loadPolicy, savePolicy } from './purchasesApi'

// The `own_account` section of the administrative rules, read by the STAFF (GET), saved by the ADMINS
// (own_account.policy) with a PATCH of the changed fields; 400 `invalid_policy` puts each message on
// its field. onSaved() after a saved PATCH (the void roles are a policy role: the user is read again).
const SWITCHES = Object.freeze(['perishable_olives'])
const NUMBERS = Object.freeze({ supplier_payment_due_warning_days: { min: 1, max: 60 } })
// fields shown at a fixed value, never sent: the server does not take another one yet
const FIXED = Object.freeze({ self_invoice_deferred: 'off' })
const asText = (value) => (value === null || value === undefined ? '' : String(value))

const draftOf = (data) => Object.fromEntries(POLICY_FIELDS.map((field) => [field, SWITCHES.includes(field) ? Boolean(data[field]) : asText(data[field])]))
const apiValue = (field, value) => (NUMBERS[field] ? Number(String(value).trim()) : value)
function valid(field, value) {
  if (!NUMBERS[field]) return true
  const text = String(value).trim()
  if (!/^\d+$/.test(text)) return false
  return Number(text) >= NUMBERS[field].min && Number(text) <= NUMBERS[field].max
}

export default function OwnAccountPolicyPanel({ user, onSaved }) {
  if (!can(user, 'purchases.write')) return null
  return <Policy canWrite={can(user, 'own_account.policy')} onSaved={onSaved} />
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
  const savingRef = useRef(false)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await loadPolicy()
      if (!mounted.current) return
      setSaved(data)
      setDraft(draftOf(data))
    } catch (err) {
      if (mounted.current) setLoadError(errorText(err, 'purchases.policy.load_failed'))
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <ErrorAlert error={loadError} data-test-subj="policy-own-account-error">
        <Button mt="xs" size="xs" variant="outline" color="red" onClick={load} data-test-subj="policy-own-account-retry">{t('purchases.common.retry')}</Button>
      </ErrorAlert>
    )
  }
  if (!saved || !draft) return <Loader data-test-subj="policy-own-account-loading" />

  const original = draftOf(saved)
  const changed = POLICY_FIELDS.filter((field) => !(field in FIXED) && String(draft[field]) !== String(original[field]))
  const invalid = POLICY_FIELDS.filter((field) => !valid(field, draft[field]))
  const set = (field, value) => setDraft((previous) => ({ ...previous, [field]: value }))

  const save = async (event) => {
    event?.preventDefault?.()
    if (savingRef.current || !changed.length || invalid.length || !canWrite || offline.disabled) return
    savingRef.current = true
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    try {
      const data = await savePolicy(Object.fromEntries(changed.map((field) => [field, apiValue(field, draft[field])])))
      if (!mounted.current) return
      setSaved(data)
      setDraft(draftOf(data))
      notify.success(t('purchases.policy.saved'), null, { 'data-test-subj': 'policy-own-account-saved' })
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldErrors(err.data?.errors ?? {})
      setSaveError(errorText(err, 'purchases.policy.save_failed'))
    } finally {
      savingRef.current = false
      if (mounted.current) setSaving(false)
    }
  }

  const fieldError = (field) => {
    const server = fieldErrors[field]
    if (server) return Array.isArray(server) ? server.join(' ') : String(server)
    return !valid(field, draft[field]) ? t('purchases.common.invalid_value') : null
  }
  const common = (field) => ({
    label: t(`purchases.policy.fields.${field}`),
    description: t(`purchases.policy.help.${field}`),
    error: fieldError(field),
    disabled: !canWrite,
    'data-test-subj': `policy-own-account-${field}`,
  })
  const control = (field) => {
    if (SWITCHES.includes(field)) {
      const { label, description, error, ...rest } = common(field)
      return (
        <Stack key={field} gap={4}>
          <Text size="sm" fw={500}>{label}</Text>
          <Checkbox {...rest} label={draft[field] ? t('purchases.policy.on') : t('purchases.policy.off')} description={description} error={error}
            checked={draft[field]} onChange={(event) => set(field, event.currentTarget.checked)} />
        </Stack>
      )
    }
    if (NUMBERS[field]) {
      return <TextInput key={field} {...common(field)} type="number" inputMode="numeric" min={NUMBERS[field].min} max={NUMBERS[field].max} step={1}
        value={draft[field]} onChange={(event) => set(field, event.currentTarget.value)} />
    }
    if (field in FIXED) {
      return (
        <NativeSelect key={field} {...common(field)} description={t('purchases.policy.not_available')} disabled value={FIXED[field]}
          data={[{ value: FIXED[field], label: t(`purchases.policy.choices.${field}.${FIXED[field]}`) }]} />
      )
    }
    return (
      <NativeSelect key={field} {...common(field)} value={draft[field]} onChange={(event) => set(field, event.currentTarget.value)}
        data={POLICY_CHOICES[field].map((value) => ({ value, label: t(`purchases.policy.choices.${field}.${value}`) }))} />
    )
  }

  return (
    <Paper withBorder p="lg" data-test-subj="policy-own-account-panel">
      <form onSubmit={save} noValidate>
        <Stack gap="md">
          <div>
            <Title order={2} size="h4">{t('purchases.policy.title')}</Title>
            <Text size="sm" c="dimmed">{t('purchases.policy.description')}</Text>
          </div>
          {!canWrite && (
            <Group gap="xs" data-test-subj="policy-own-account-read-only">
              <IconLock size={16} aria-hidden />
              <Text size="sm">{t('purchases.policy.read_only')}</Text>
            </Group>
          )}
          {POLICY_FIELDS.map(control)}
          <ErrorAlert error={saveError} data-test-subj="policy-own-account-save-error" />
          <Group justify="space-between" align="center">
            <Text size="xs" c="dimmed">
              {saved.updated_by_username
                ? t('purchases.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username })
                : t('purchases.policy.never_updated')}
            </Text>
            {canWrite && (
              <OnlineOnly>
                <Button variant="filled" type="submit" loading={saving} disabled={!changed.length || invalid.length > 0} data-test-subj="policy-own-account-save">
                  {t('purchases.policy.save')}
                </Button>
              </OnlineOnly>
            )}
          </Group>
        </Stack>
      </form>
    </Paper>
  )
}
