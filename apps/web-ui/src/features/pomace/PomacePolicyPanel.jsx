import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Paper, Radio, Skeleton, Stack, Text, Title } from '@mantine/core'
import { IconLock, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert, notify } from '../../ui'
import { POMACE, parseDecimal } from './pomaceApi'

const OWNERS = Object.freeze(['mill', 'customer'])
const FIELDS = Object.freeze(['sian_pomace_percent', 'pomace_ownership_default', 'pomace_value_per_tonne'])

// The pomace fields of the `byproducts` section of the administrative rules: the percentage
// declared to the SIAN (no default: without it no production is recorded and every exit is
// refused), who owns the pomace of the third-party milling and its value per tonne (for the 5 %
// warning). Read by the STAFF, saved by the ADMINS (byproducts.classify) with a PATCH of its own
// fields; onSaved() after a PATCH the server accepted.
export default function PomacePolicyPanel({ user, onSaved }) {
  if (!can(user, 'byproducts.read')) return null
  return <Policy canWrite={can(user, 'byproducts.classify')} onSaved={onSaved} />
}

const formOf = (data) => ({
  sian_pomace_percent: data.sian_pomace_percent ?? '', pomace_ownership_default: data.pomace_ownership_default,
  pomace_value_per_tonne: data.pomace_value_per_tonne ?? '',
})

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await apiFetch(POMACE.policy)
      if (!mounted.current) return
      setSaved(data)
      setForm(formOf(data))
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('pomace.policy.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <ErrorAlert error={loadError} data-test-subj="policy-pomace-error">
        <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="policy-pomace-retry">
          {t('pomace.retry')}
        </Button>
      </ErrorAlert>
    )
  }
  if (!saved || !form) return <Stack gap="xs" data-test-subj="policy-pomace-loading">{[0, 1, 2].map((row) => <Skeleton key={row} height={12} radius="sm" />)}</Stack>

  const percent = form.sian_pomace_percent === '' ? null : parseDecimal(form.sian_pomace_percent, 2, { max: 100 })
  const value = form.pomace_value_per_tonne === '' ? null : parseDecimal(form.pomace_value_per_tonne, 2, { allowZero: true })
  const percentInvalid = form.sian_pomace_percent !== '' && percent === null
  const valueInvalid = form.pomace_value_per_tonne !== '' && value === null
  const original = formOf(saved)
  const dirty = FIELDS.some((field) => String(form[field] ?? '') !== String(original[field] ?? ''))
  const set = (field) => (next) => setForm((previous) => ({ ...previous, [field]: next }))

  const save = async (event) => {
    event?.preventDefault?.()
    if (!dirty || percentInvalid || valueInvalid || !canWrite || offline.disabled || saving) return
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    try {
      const body = { sian_pomace_percent: percent, pomace_ownership_default: form.pomace_ownership_default, pomace_value_per_tonne: value }
      const data = await apiFetch(POMACE.policy, { method: 'PATCH', body })
      setSaved(data)
      setForm(formOf(data))
      notify.success(t('pomace.policy.saved'), null, { 'data-test-subj': 'policy-pomace-saved' })
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldErrors(err.data?.errors ?? {})
      setSaveError(describeError(err, t('pomace.policy.save_failed')))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  return (
    <Paper withBorder p="md" data-test-subj="policy-pomace-panel">
      <Title order={2} size="h4">{t('pomace.policy.title')}</Title>
      <Text size="sm" c="dimmed" mt={4} mb="md">{t('pomace.policy.description')}</Text>
      <form onSubmit={save} noValidate>
        <Stack gap="md">
          {!canWrite && (
            <Group gap={6} c="dimmed" data-test-subj="policy-pomace-read-only">
              <IconLock size={14} aria-hidden />
              <Text size="sm">{t('pomace.policy.read_only')}</Text>
            </Group>
          )}
          <DecimalInput label={t('pomace.policy.percent')} description={t('pomace.policy.percent_help')} unit="%" value={form.sian_pomace_percent}
            disabled={!canWrite} error={fieldErrors.sian_pomace_percent || percentInvalid || undefined} onChange={set('sian_pomace_percent')}
            data-test-subj="policy-pomace-sian_pomace_percent" />
          <Radio.Group label={t('pomace.policy.owner')} description={t('pomace.policy.owner_help')} value={form.pomace_ownership_default ?? ''}
            onChange={set('pomace_ownership_default')} error={fieldErrors.pomace_ownership_default || undefined} name="policy-pomace-owner">
            <Group gap="lg" mt="xs">
              {OWNERS.map((owner) => (
                <Radio key={owner} value={owner} label={t(`pomace.owners.${owner}`)} disabled={!canWrite}
                  wrapperProps={{ 'data-test-subj': `policy-pomace-owner-${owner}` }} />
              ))}
            </Group>
          </Radio.Group>
          <DecimalInput label={t('pomace.policy.value')} description={t('pomace.policy.value_help')} unit="€/t" value={form.pomace_value_per_tonne}
            disabled={!canWrite} error={fieldErrors.pomace_value_per_tonne || valueInvalid || undefined} onChange={set('pomace_value_per_tonne')}
            data-test-subj="policy-pomace-pomace_value_per_tonne" />
          <ErrorAlert error={saveError || null} data-test-subj="policy-pomace-save-error" />
          <Group justify="space-between" align="center" wrap="wrap">
            <Text size="xs" c="dimmed">
              {saved.updated_by_username
                ? t('pomace.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username })
                : t('pomace.policy.never_updated')}
            </Text>
            {canWrite && (
              <OnlineOnly>
                <Button variant="filled" type="submit" loading={saving} disabled={!dirty || percentInvalid || valueInvalid} data-test-subj="policy-pomace-save">{t('pomace.policy.save')}</Button>
              </OnlineOnly>
            )}
          </Group>
        </Stack>
      </form>
    </Paper>
  )
}
