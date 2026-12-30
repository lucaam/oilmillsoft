import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Paper, Radio, Skeleton, Stack, Text, Title } from '@mantine/core'
import { IconLock, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { ErrorAlert, notify } from '../../ui'
import { POLICY_PATH, UNVERIFIED_POLICIES } from './byproductsApi'

// The `byproducts` section of the administrative rules: what the sale of an article not verified
// as a by-product does (`warn`, `confirm` the default, `block`). Read by the STAFF, saved with a
// PATCH by the ADMINS (byproducts.classify); onSaved() after a PATCH the server accepted. The
// audit keeps the previous value: no undo.
export default function ByProductsPolicyPanel({ user, onSaved }) {
  if (!can(user, 'byproducts.read')) return null
  return <Policy canWrite={can(user, 'byproducts.classify')} onSaved={onSaved} />
}

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [value, setValue] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [saving, setSaving] = useState(false)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await apiFetch(POLICY_PATH)
      if (!mounted.current) return
      setSaved(data)
      setValue(data.byproduct_unverified_sale)
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('byproducts.policy.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <ErrorAlert error={loadError} data-test-subj="policy-byprod-error">
        <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="policy-byprod-retry">
          {t('byproducts.retry')}
        </Button>
      </ErrorAlert>
    )
  }
  if (!saved) return <Stack gap="xs" data-test-subj="policy-byprod-loading">{[0, 1, 2].map((row) => <Skeleton key={row} height={12} radius="sm" />)}</Stack>

  const dirty = value !== saved.byproduct_unverified_sale
  const save = async (event) => {
    event?.preventDefault?.()
    if (!dirty || !canWrite || offline.disabled || saving) return
    setSaving(true)
    setSaveError('')
    setFieldError('')
    try {
      const data = await apiFetch(POLICY_PATH, { method: 'PATCH', body: { byproduct_unverified_sale: value } })
      setSaved(data)
      setValue(data.byproduct_unverified_sale)
      notify.success(t('byproducts.policy.saved'), null, { 'data-test-subj': 'policy-byprod-saved' })
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldError(err.data?.errors?.byproduct_unverified_sale ?? '')
      setSaveError(describeError(err, t('byproducts.policy.save_failed')))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  return (
    <Paper withBorder p="md" data-test-subj="policy-byprod-panel">
      <Title order={2} size="h4">{t('byproducts.policy.title')}</Title>
      <Text size="sm" c="dimmed" mt={4} mb="md">{t('byproducts.policy.description')}</Text>
      <form onSubmit={save} noValidate>
        <Stack gap="md">
          {!canWrite && (
            <Group gap={6} c="dimmed" data-test-subj="policy-byprod-read-only">
              <IconLock size={14} aria-hidden />
              <Text size="sm">{t('byproducts.policy.read_only')}</Text>
            </Group>
          )}
          <Radio.Group label={t('byproducts.policy.unverified_label')} description={t('byproducts.policy.unverified_help')} value={value}
            onChange={setValue} error={fieldError || undefined} name="policy-byprod-unverified" data-test-subj="policy-byprod-unverified">
            <Stack gap="xs" mt="xs">
              {UNVERIFIED_POLICIES.map((option) => (
                <Radio key={option} value={option} label={t(`byproducts.policy.unverified_${option}`)} disabled={!canWrite}
                  wrapperProps={{ 'data-test-subj': `policy-byprod-unverified-${option}` }} />
              ))}
            </Stack>
          </Radio.Group>
          <ErrorAlert error={saveError || null} data-test-subj="policy-byprod-save-error" />
          <Group justify="space-between" align="center" wrap="wrap">
            <Text size="xs" c="dimmed" data-test-subj="policy-byprod-updated">
              {saved.updated_by_username
                ? t('byproducts.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username })
                : t('byproducts.policy.never_updated')}
            </Text>
            {canWrite && (
              <OnlineOnly>
                <Button variant="filled" type="submit" loading={saving} disabled={!dirty} data-test-subj="policy-byprod-save">{t('byproducts.policy.save')}</Button>
              </OnlineOnly>
            )}
          </Group>
        </Stack>
      </form>
    </Paper>
  )
}
