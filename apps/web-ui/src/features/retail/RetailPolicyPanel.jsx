import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Loader, NativeSelect, Paper, Stack, Switch, Text, Title } from '@mantine/core'
import { IconCircleCheck, IconLock } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { ErrorAlert } from '../../ui'
import { loadPolicy, savePolicy } from './retailApi'
import { POLICY_CHOICES } from './retailModel'
import RetryButton from '../einvoicing/RetryButton'

const SELECTS = Object.freeze(['retail_require_rt_document', 'retail_s0_period', 'retail_void_roles'])
const FIELDS = Object.freeze([...SELECTS, 'retail_return_restock'])

// The `retail` section of the administrative rules: a sale without the document of the cash
// register, the S0 period, a returned unit back on sale or in quarantine, who voids or refunds a
// sale (a policy role, so onSaved reloads the user). Bulk oil is never sold to a consumer (the
// server refuses it), so it is no rule; the RT adapter is in the e-invoicing section.
// Props: { user, onSaved }: GET /admin-policy/retail/ (STAFF), PATCH with can(user, 'retail.policy');
// onSaved() after a PATCH the server accepted. The tab `admin-policies-tab-retail` of
// AdminPoliciesPage.
export default function RetailPolicyPanel({ user, onSaved }) {
  if (!can(user, 'retail.sell')) return null
  return <Policy canWrite={can(user, 'retail.policy')} onSaved={onSaved} />
}

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const mounted = useRef(true)

  const apply = (data) => {
    setSaved(data)
    setForm(Object.fromEntries(FIELDS.map((field) => [field, data[field]])))
  }

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await loadPolicy()
      if (mounted.current) apply(data)
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('retail.policy.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) return <ErrorAlert error={loadError} data-test-subj="policy-retail-error">
        <RetryButton onClick={load} testSubj="policy-retail-retry" label={t('retail.retry')} />
      </ErrorAlert>
  if (!saved || !form) return <Loader data-test-subj="policy-retail-loading" />

  const changes = Object.fromEntries(FIELDS.filter((field) => form[field] !== saved[field]).map((field) => [field, form[field]]))
  const dirty = Object.keys(changes).length > 0
  const set = (field, value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setJustSaved(false)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (!dirty || !canWrite || offline.disabled) return
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    setJustSaved(false)
    try {
      apply(await savePolicy(changes))
      setJustSaved(true)
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldErrors(err.data?.errors ?? {})
      setSaveError(describeError(err, t('retail.policy.save_failed')))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  return (
    <Paper withBorder p="lg" data-test-subj="policy-retail-panel">
      <form onSubmit={save}>
        <Stack gap="md">
          <div>
            <Title order={2} size="h4">{t('retail.policy.title')}</Title>
            <Text size="sm" c="dimmed">{t('retail.policy.description')}</Text>
          </div>
          {!canWrite && (
            <Group gap={6} c="dimmed" data-test-subj="policy-retail-read-only">
              <IconLock size={16} aria-hidden />
              <Text size="sm">{t('retail.policy.read_only')}</Text>
            </Group>
          )}
          {SELECTS.map((field) => (
            <NativeSelect key={field} maw={480} label={t(`retail.policy.${field}`)} description={t(`retail.policy.${field}_help`)} value={form[field]}
              disabled={!canWrite} error={fieldErrors[field]} onChange={(event) => set(field, event.currentTarget.value)}
              data={POLICY_CHOICES[field].map((value) => ({ value, label: t(`retail.policy.choices.${field}.${value}`) }))}
              data-test-subj={`policy-retail-${field}`} />
          ))}
          <Switch label={t('retail.policy.retail_return_restock')} description={t('retail.policy.retail_return_restock_help')} checked={Boolean(form.retail_return_restock)}
            disabled={!canWrite} error={fieldErrors.retail_return_restock} onChange={(event) => set('retail_return_restock', event.currentTarget.checked)}
            data-test-subj="policy-retail-retail_return_restock" />
          {justSaved && (
            <Group gap={6} c="green.8" data-test-subj="policy-retail-saved">
              <IconCircleCheck size={18} aria-hidden />
              <Text size="sm">{t('retail.policy.saved')}</Text>
            </Group>
          )}
          <ErrorAlert error={saveError} data-test-subj="policy-retail-save-error" />
          <Group justify="space-between" align="center" wrap="wrap">
            <Text size="xs" c="dimmed">
              {saved.updated_by_username ? t('retail.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username }) : t('retail.policy.never_updated')}
            </Text>
            {canWrite && (
              <OnlineOnly>
                <Button type="submit" loading={saving} disabled={!dirty} data-test-subj="policy-retail-save">{t('retail.policy.save')}</Button>
              </OnlineOnly>
            )}
          </Group>
        </Stack>
      </form>
    </Paper>
  )
}
